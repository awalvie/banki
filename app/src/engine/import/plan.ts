import { sha1, uuid } from "../crypto";
import { BrokenFile } from "../apkg/errors";
import { mediaNamesIn, mediaRefs, renameMediaIn, safeMediaName } from "../apkg/media";
import type { ReadCard, ReadCollection, ReadDeck, ReadNote, ReadNoteType, ReadReview } from "../apkg/types";
import { COVERS, EMOJI } from "../engine";
import { newDeckOptions, type Settings } from "../settings";
import { SCHEDULE_COLUMNS } from "../review";
import { insertRows, sql, updateRows, type Row, type RowUpdate } from "../rows";
import type { MediaFile } from "../media";
import type { Statement } from "../store";
import { encodeKeptNoteType } from "../kept-note-type";
import { memoryFromInterval, START_EASE, type Memory } from "../schedule";
import { answersOf, changesSchedule } from "./answers";
import { cardKey, type Existing, type ExistingCard } from "./existing";
import { cardSides, type SideType } from "../sides";
import { noteKindOf, type NoteKind } from "./note-kind";
import { MAX_LOOK, type CardsFound, type ImportedDeck, type UpdateCounts } from "./types";

const CARD_BATCH = 1000;

export interface Plan {
  /** The whole write, in order. Run it as one transaction. */
  statements: Statement[];
  /** The decks of the file, in order. A deck that was already here has its `id`; the others have a `key` and SQLite gives them an id. */
  decks: (Omit<ImportedDeck, "id"> & { id?: number; key: string })[];
  /** Each note's guid with the name of the deck of its first card, to tell the user what is already here. */
  noteDecks: [guid: string, deck: string][];
  /** The names of the files it adds. */
  media: string[];
  /** Set for an update. */
  update?: UpdateCounts;
  /** The cards it adds and changes, as they show. */
  cards: CardsFound;
}

export interface PlanContext {
  now: number;
  /** A key that no other import has. The decks of this import carry it, so the write finds them again by it, not by their ids. */
  importKey: string;
  /** How many decks banki has, so the new decks carry on the cover order. */
  existingDecks: number;
  replay: (log: ReadReview[]) => Memory | null;
  /** The choices for the whole app: the start values of a new deck. */
  settings: Settings;
  /** Called every thousand cards. It may wait, so a cancel can get in. */
  tick: (done: number, total: number) => Promise<void>;
  /**
   * "Keep both": give every note a new guid, so it cannot meet the notes that are already here, and
   * name a top-level deck that is here "<name> (2)", or the next free number. `deckNames` are the live decks.
   */
  keepBoth?: { deckNames: string[] };
  /** The top-level decks that are here. A new deck with one of these names is named "<name> (2)", or the next free number. */
  taken?: string[];
  /** The bytes banki holds for the media names of the file. A name with other bytes is renamed, as Anki does. */
  mediaHere?: Map<string, MediaFile>;
  /** Set for an update: what banki holds. Notes, cards and decks that are there are changed, not made again. */
  existing?: Existing;
  /** Put every new card in this deck, and make no deck. Needs `existing`. */
  into?: Existing["decks"][number];
}

const hex = async (bytes: Uint8Array) =>
  Array.from(await sha1(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

const MAX_MEDIA_NAME = 120;

/** foo.jpg becomes foo-<sha1>.jpg. Anki's `add_hash_suffix_to_file_stem` (`rslib/src/media/files.rs` L219-226), without its byte-exact truncation. */
export const withHash = (name: string, hash: string) => {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot === -1 ? [name, ""] : [name.slice(0, dot), name.slice(dot + 1).slice(0, 10)];
  return `${stem.slice(0, MAX_MEDIA_NAME - 41 - ext.length - 2)}-${hash}.${ext}`;
};

/** Anki leaves the files whose name starts with `_` or `latex-` as they are when the name is taken (`apkg/import/media.rs` L143-145). */
export const isStatic = (name: string) => name.startsWith("_") || name.startsWith("latex-");

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The media to write, and the names to change in the notes. Anki's rules (`rslib/src/import_export/package/apkg/import/media.rs`
 * L85-101): a name that is here with the same bytes is not written again; with other bytes, the new file gets
 * its name with its SHA-1 added, and the notes use that name.
 */
async function resolveMedia(media: Map<string, Uint8Array>, here: Map<string, MediaFile>) {
  const write = new Map<string, Uint8Array>();
  const renames = new Map<string, string>();
  for (const [name, bytes] of media) {
    const old = here.get(name);
    if (!old) write.set(name, bytes);
    else if (!isStatic(name) && !sameBytes(old.bytes, bytes)) {
      const fresh = withHash(name, await hex(bytes));
      renames.set(name, fresh);
      write.set(fresh, bytes);
    }
  }
  return { write, renames };
}

/** "Norsk" becomes "Norsk (2)", or the next number that no deck uses. Only the top-level name changes, so a sub-deck stays in its parent. `taken` are the names of the top decks here. */
function keepBothNames(names: string[], taken: string[]) {
  const top = (name: string) => name.split("::")[0];
  const used = new Set(taken);
  const renamed = new Map<string, string>();
  for (const t of new Set(names.map(top))) {
    if (!used.has(t)) continue;
    let n = 2;
    while (used.has(`${t} (${n})`)) n++;
    renamed.set(t, `${t} (${n})`);
  }
  return (name: string) => {
    const [first, ...rest] = name.split("::");
    return [renamed.get(first) ?? first, ...rest].join("::");
  };
}

type PlannedDeck = {
  ankiId: number | null;
  /** The deck's own part, "Verb". */
  name: string;
  /** The full name, "Norsk::Verb". */
  path: string;
  /** Where the parent is in the list. null for a top deck. */
  parent: number | null;
  newPerDay?: number;
  newMixed?: boolean;
};

/** Every deck of the tree, parents first. A parent that only shows in a sub-deck's name is a deck too. */
function flattenDecks(decks: ReadDeck[], parent: PlannedDeck | null = null, out: PlannedDeck[] = []): PlannedDeck[] {
  for (const deck of decks) {
    const path = parent ? `${parent.path}::${deck.name}` : deck.name;
    const planned = { ankiId: deck.id, name: deck.name, path, parent: parent ? out.indexOf(parent) : null, newPerDay: deck.newPerDay, newMixed: deck.newMixed };
    if (!deck.isEmptyDefault) out.push(planned);
    flattenDecks(deck.children, deck.isEmptyDefault ? parent : planned, out);
  }
  return out;
}

/**
 * For each deck of the file, the deck here that it updates, or none when it is new.
 * First the deck with the same full name. Then, for a deck with no such match (renamed here or in Anki),
 * the deck that holds most of its cards. A deck here matches one deck of the file, so the new cards of a
 * new Anki deck do not go into the deck its moved cards came from. But a deck of the file that brings no
 * new card (in it or below it) is not made just to stay empty.
 */
function placeDecks(flat: PlannedDeck[], cards: ReadCard[], notes: Map<number, ReadNote>, deckIndex: Map<number, number>, existing: Existing) {
  // Per deck of the file: how many of its cards each deck here holds, and whether it brings a new card.
  const hits = flat.map(() => new Map<number, number>());
  const brings = flat.map(() => false);
  const own = flat.map(() => false);
  for (const card of cards) {
    const at = deckIndex.get(card.deckId);
    const guid = notes.get(card.noteId)?.guid;
    if (at === undefined || guid === undefined) continue;
    const here = existing.cards.get(cardKey(guid, card.template));
    if (here) hits[at].set(here.deckId, (hits[at].get(here.deckId) ?? 0) + 1);
    else brings[at] = own[at] = true;
  }
  // Parents come first in the list, so from the end a child is done before its parent.
  for (let i = flat.length - 1; i >= 0; i--) {
    const parent = flat[i].parent;
    if (parent !== null && brings[i]) brings[parent] = true;
  }

  const known = flat.map(() => undefined as Existing["decks"][number] | undefined);
  // A deck of the file that is not here and has no card to bring: it is not made. The value is the deck here
  // that holds most of the cards of it and of its sub-decks, or none.
  const gone = new Map<number, Existing["decks"][number] | undefined>();
  const claimed = new Set<number>();
  const claim = (i: number, deck: Existing["decks"][number]) => {
    known[i] = deck;
    claimed.add(deck.id);
  };
  const byId = new Map(existing.decks.map((d) => [d.id, d]));
  const byPath = new Map<string, Existing["decks"]>();
  for (const d of existing.decks) {
    const same = byPath.get(d.path);
    if (same) same.push(d);
    else byPath.set(d.path, [d]);
  }
  flat.forEach((d, i) => {
    const count = (x: Existing["decks"][number]) => hits[i].get(x.id) ?? 0;
    // The sort is stable, so of two with the same count the oldest wins.
    const [best] = (byPath.get(d.path) ?? []).filter((x) => !claimed.has(x.id)).sort((a, b) => count(b) - count(a));
    if (best) claim(i, best);
  });
  const most = flat.map((_, i) => [...hits[i]].sort((a, b) => b[1] - a[1])[0]);
  const rest = flat.map((_, i) => i).filter((i) => !known[i] && most[i]).sort((a, b) => most[b][1] - most[a][1]);
  for (const i of rest) {
    const deck = byId.get(most[i][0])!;
    if (!claimed.has(deck.id)) claim(i, deck);
    else if (!brings[i]) known[i] = deck;
  }
  // Children first. A deck with no card of its own, moved here or in Anki, is the parent of its moved sub-deck.
  // It is made only when it brings a card or has a sub-deck to make. So a deck that was moved or deleted here
  // does not come back empty, because its cards are now elsewhere.
  const needed = [...own];
  const below = flat.map((_, i) => new Map(hits[i]));
  for (let i = flat.length - 1; i >= 0; i--) {
    if (!known[i]) {
      const parent = flat.map((d, c) => (d.parent === i && known[c] ? byId.get(known[c]!.parentId ?? -1) : undefined))
        .find((x) => x && !claimed.has(x.id) && x.name === flat[i].name);
      if (parent) claim(i, parent);
    }
    const up = flat[i].parent;
    if (!known[i] && !needed[i]) gone.set(i, byId.get([...below[i]].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1));
    else if (!known[i] && up !== null) needed[up] = true;
    if (up !== null) for (const [deck, n] of below[i]) below[up].set(deck, (below[up].get(deck) ?? 0) + n);
  }
  return { known, gone };
}

/** The key of deck number `i` of this import. */
const deckKey = (importKey: string, i: number) => `${importKey}:${i}`;

const REVIEW_KIND: Record<ReadReview["kind"], string> = {
  learning: "learn",
  review: "review",
  relearning: "relearn",
  filtered: "filtered",
  manual: "manual",
  rescheduled: "rescheduled",
  unknown: "unknown",
};

/**
 * The kind banki stores. Anki marks a reset (a Manual row) and a cram review (a Filtered row) by ease factor 0, and the
 * same kinds with a factor are a set-due row and a rescheduling row (`rslib/src/revlog/mod.rs` L101-129, see `answers.ts`).
 * banki keeps no factor, so the two get their own kinds and an export can write each back as it was.
 */
const storedKind = (r: ReadReview) =>
  r.factor === 0 && r.kind === "manual" ? "reset" : r.factor === 0 && r.kind === "filtered" ? "cram" : REVIEW_KIND[r.kind];

/**
 * Turns what the reader found into the rows to write. Nothing here touches the store, and no row
 * carries an id of its own: decks, notes and cards are found again by what they are (the newest
 * deck, the guid, the guid with the card's number), so no other write can take an id from the import.
 * The fields stay as Anki wrote them, HTML and all: a later export needs them. Cleaning is for render time.
 */
export async function planImport(col: ReadCollection, ctx: PlanContext): Promise<Plan> {
  const { existing, into } = ctx;
  const fileDecks = flattenDecks(col.decks);
  // With one deck to go in, the decks of the file count as that deck.
  const flat: PlannedDeck[] = into ? [{ ankiId: null, name: into.name, path: into.path, parent: null }] : fileDecks;
  const avoid = ctx.keepBoth?.deckNames ?? (existing ? undefined : ctx.taken);
  const pathOf = avoid ? keepBothNames(flat.map((d) => d.path), avoid) : (path: string) => path;
  const deckIndex = new Map(fileDecks.flatMap((d, i) => (d.ankiId === null ? [] : [[d.ankiId, into ? 0 : i] as const])));

  const noteTypes = new Map(col.noteTypes.map((t) => [t.id, t]));
  const notes = new Map(col.notes.map((n) => [n.id, n]));

  // An update puts a deck of the file in the deck that is here for it, if there is one.
  const { known, gone } = into ? { known: [into], gone: new Map<number, undefined>() } : existing ? placeDecks(flat, col.cards, notes, deckIndex, existing) : { known: flat.map(() => undefined), gone: new Map<number, undefined>() };
  // Only the decks that are not here yet are made. They take the covers and the emoji in order.
  const made = flat.filter((_, i) => !known[i] && !gone.has(i));
  const decks = flat.map((d, i) => {
    const deck = known[i] ?? gone.get(i);
    // Keep both renames the top deck only, so its sub-decks go under "Norsk (2)".
    const path = deck?.path ?? pathOf(d.path);
    const turn = ctx.existingDecks + made.indexOf(d);
    return { ...d, path, name: deck?.name ?? (d.parent === null ? path : d.name), known: deck, skip: gone.has(i) && !deck, cover: deck?.cover ?? COVERS[turn % COVERS.length], emoji: deck?.emoji ?? EMOJI[turn % EMOJI.length] };
  });
  const stats = decks.map(() => ({ cards: 0, withHistory: 0, cannotShow: 0, media: new Set<string>(), missingImages: new Set<string>(), missingSounds: new Set<string>() }));

  // A name is checked again here, because it becomes a key in the database.
  const media = new Map<string, Uint8Array>();
  for (const [name, bytes] of col.media) {
    const safe = safeMediaName(name);
    if (safe) media.set(safe, bytes);
  }
  const { write: mediaWrite, renames } = await resolveMedia(media, ctx.mediaHere ?? new Map());
  // A renamed file is written only when a note that is written uses it, as Anki does (`apkg/import/media.rs` L117-122).
  const renamed = new Set(renames.values());

  const kinds = new Map<number, NoteKind>();
  const sideTypes = new Map<number, SideType>();
  const reviews = new Map<number, ReadReview[]>();
  for (const r of col.reviews) {
    const log = reviews.get(r.cardId);
    if (log) log.push(r);
    else reviews.set(r.cardId, [r]);
  }

  const noteRows: Row[] = [];
  const noteUpdates: RowUpdate[] = [];
  const cardUpdates: RowUpdate[] = [];
  const guids = new Map<number, string>();
  const counts: UpdateCounts = { updated: 0, added: 0, kept: 0, skipped: 0 };
  const found: CardsFound = { added: [], changed: [], progress: [], progressCount: 0 };
  const textChanged = new Set<string>();
  const skipped = new Set<string>();
  /** The media names the notes that are written use. */
  const used = new Set<string>();
  const noteDecks: Plan["noteDecks"] = [];
  const seenNotes = new Set<number>();
  const cardRows: Row[] = [];
  const reviewRows: Row[] = [];
  let seen = 0;

  for (const card of col.cards) {
    // Every card counts here, the ones an update only changes too.
    if (seen > 0 && seen % CARD_BATCH === 0) await ctx.tick(seen, col.cards.length);
    seen++;
    const note = notes.get(card.noteId);
    const type = note && noteTypes.get(note.noteTypeId);
    const at = deckIndex.get(card.deckId);
    if (!note || !type || at === undefined) throw new BrokenFile(`Card ${card.id} points at something the file does not hold.`);
    if (!kinds.has(type.id)) kinds.set(type.id, noteKindOf(type));
    const kind = kinds.get(type.id)!;

    if (!seenNotes.has(note.id)) {
      seenNotes.add(note.id);
      guids.set(note.id, ctx.keepBoth ? uuid() : note.guid);
      noteDecks.push([note.guid, flat[at].path]);
      const fields = renames.size > 0 ? note.fields.map((f) => renameMediaIn(f, renames)) : note.fields;
      const row = {
        kind, fields: JSON.stringify(fields), field_names: JSON.stringify(type.fields),
        tags: JSON.stringify(note.tags), mod: note.modifiedAt, source: encodeKeptNoteType(type),
      };
      const here = existing?.notes.get(note.guid);
      if (!here) {
        noteRows.push({ guid: guids.get(note.id)!, ...row });
        for (const f of fields) for (const name of mediaNamesIn(f)) used.add(name);
      }
      // Anki skips a note whose note type differs (`apkg/import/notes.rs` L416-419) and takes one whose `mod` is newer (L521-529).
      else if (here.kind !== kind) skipped.add(note.guid);
      else if (note.modifiedAt > here.mod) {
        noteUpdates.push({ set: row, where: { guid: note.guid } });
        for (const f of fields) for (const name of mediaNamesIn(f)) used.add(name);
        if (here.fields !== row.fields) textChanged.add(note.guid);
      }
    }
    if (skipped.has(note.guid)) {
      counts.skipped++;
      continue;
    }
    const guid = guids.get(note.id)!;

    const log = reviews.get(card.id) ?? [];
    // Anki's order: its FSRS data, then the review log, then the interval (a learning card has none).
    const memory = card.state === "new" ? null
      : (card.memory ?? ctx.replay(log) ?? (card.interval > 0 ? memoryFromInterval(card.interval, card.ease || START_EASE) : null));
    const deckId = decks[at].known?.id ?? sql("(SELECT id FROM deck WHERE import_key = ?)", deckKey(ctx.importKey, at));
    let sideType = sideTypes.get(type.id);
    if (!sideType) sideTypes.set(type.id, (sideType = { cloze: type.kind === "cloze", fields: type.fields, templates: type.templates, originalStockKind: type.source.originalStockKind }));
    const { shown, front, back } = cardSides(sideType, card.template, note.fields, note.tags.length > 0);
    // For a note that is here, its stored text can differ from the file's, so that flag is worked out later (`shows.ts`).
    const row: Row = { ...cardRow(card, guid, deckId, memory, log), shows: existing?.notes.has(note.guid) ? -1 : Number(shown) };
    const banki = existing?.cards.get(cardKey(note.guid, card.template));
    // Reviews the card does not have yet: all of them for a new card, the newer ones when the file's progress is taken.
    let fresh = log;
    if (banki === undefined) {
      cardRows.push(row);
      counts.added++;
      if (found.added.length < MAX_LOOK) found.added.push({ front, back });
    } else {
      // Anki never updates a card; banki takes the file's progress when it is newer than its own (see `isNewer`).
      const newer = isNewer(card, row, log, banki);
      if (newer) cardUpdates.push({ set: Object.fromEntries(PROGRESS.map((c) => [c, row[c]])), where: { note_id: row.note_id, ord: card.template } });
      if (newer || textChanged.has(note.guid)) {
        counts.updated++;
        if (!textChanged.has(note.guid)) {
          found.progressCount++;
          if (found.progress.length < MAX_LOOK) found.progress.push({ front, back });
        } else if (found.changed.length < MAX_LOOK) {
          const old = cardSides(sideType, card.template, JSON.parse(existing!.notes.get(note.guid)!.fields) as string[], note.tags.length > 0);
          found.changed.push({ front, back, was: { front: old.front, back: old.back } });
        }
      } else counts.kept++;
      fresh = newer ? log.filter((r) => r.id > banki.latestReview) : [];
    }
    for (const r of fresh) {
      reviewRows.push({
        card_id: sql("(SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE note.guid = ? AND card.ord = ?)", guid, card.template),
        reviewed_at: r.id, rating: r.rating, kind: storedKind(r), duration_ms: r.timeMs,
      });
    }

    const s = stats[at];
    s.cards++;
    if (card.state !== "new" || log.length > 0) s.withHistory++;
    if (!shown) s.cannotShow++;
    for (const field of note.fields) {
      const { images, sounds } = mediaRefs(field);
      for (const name of [...images, ...sounds]) if (media.has(name)) s.media.add(name);
      for (const name of images) if (!media.has(name)) s.missingImages.add(name);
      for (const name of sounds) if (!media.has(name)) s.missingSounds.add(name);
    }
  }

  const written = [...mediaWrite].filter(([name]) => !renamed.has(name) || used.has(name));
  const statements = [
    ...insertRows("deck", decks.flatMap((d, i) => (d.known || d.skip ? [] : [{ name: d.name, emoji: d.emoji, cover: d.cover, new_per_day: d.newPerDay ?? ctx.settings.newPerDay, new_mixed: d.newMixed ? 1 : 0, created_at: ctx.now, import_key: deckKey(ctx.importKey, i), study_options: d.parent === null ? newDeckOptions(ctx.settings) : null }]))),
    // A new deck goes under its parent: a deck that was here, or one made just above, found by its key.
    ...decks.flatMap((d, i) => {
      if (d.known || d.skip || d.parent === null) return [];
      const above = decks[d.parent].known;
      return [{
        sql: `UPDATE deck SET parent_id = ${above ? "?" : "(SELECT id FROM deck WHERE import_key = ?)"} WHERE import_key = ?`,
        params: [above ? above.id : deckKey(ctx.importKey, d.parent), deckKey(ctx.importKey, i)],
      }];
    }),
    ...insertRows("note", noteRows),
    ...updateRows("note", noteUpdates),
    ...insertRows("card", cardRows),
    ...updateRows("card", cardUpdates),
    ...insertRows("review", reviewRows),
    ...insertRows("media", written.map(([name, bytes]) => ({ name, bytes })), 20),
  ];

  return {
    statements,
    media: written.map(([name]) => name),
    noteDecks,
    update: existing && counts,
    cards: found,
    // The result names the decks that hold the file's cards. A deck that is gone gives its place to the deck with its cards, once.
    decks: decks.flatMap((d, i) => (d.skip || (gone.has(i) && decks.some((o, j) => j !== i && o.known?.id === d.known!.id && (j < i || !gone.has(j)))) ? [] : [{
      id: d.known?.id, key: deckKey(ctx.importKey, i), name: d.path, emoji: d.emoji, cover: d.cover, cards: stats[i].cards, withHistory: stats[i].withHistory,
      media: stats[i].media.size, missingImages: stats[i].missingImages.size, missingSounds: stats[i].missingSounds.size, cannotShow: stats[i].cannotShow,
    }])),
  };
}

/**
 * Is the file's schedule newer than banki's? The time of the last review, or of the last change by hand,
 * says so: see `changesSchedule` for why the card's `mod` does not. Only when neither side has such a time
 * and banki's card is still new does the file's card come in: a schedule with no log, or a new place in line.
 */
function isNewer(card: ReadCard, row: Row, log: ReadReview[], banki: ExistingCard) {
  let scheduledAt = Number(row.last_review ?? 0);
  for (const r of log) if (changesSchedule(r) && r.id > scheduledAt) scheduledAt = r.id;
  if (scheduledAt !== banki.scheduledAt) return scheduledAt > banki.scheduledAt;
  return scheduledAt === 0 && banki.state === "new" && (card.state !== "new" || card.modifiedAt > banki.modifiedAt);
}

/** What an update copies from the file's card: its schedule. `position` goes too, for a card that is still new. */
const PROGRESS = [...SCHEDULE_COLUMNS.split(", "), "position"];

function cardRow(card: ReadCard, guid: string, deckId: Row[string], memory: Memory | null, log: ReadReview[]): Row {
  const fresh = card.state === "new";
  const answers = answersOf(log);
  return {
    deck_id: deckId,
    note_id: sql("(SELECT id FROM note WHERE guid = ?)", guid),
    ord: card.template,
    state: card.state,
    // Anki's own due date stays for the first review, so "next review" is still true after the move.
    due: fresh ? null : card.dueAt,
    // An Anki card id is the time the card was made, in ms.
    created_at: card.id,
    position: fresh ? card.position : null,
    stability: memory?.stability ?? null,
    difficulty: memory?.difficulty ?? null,
    reps: card.reps,
    lapses: card.lapses,
    step: 0,
    last_review: fresh ? null : (card.lastReviewedAt ?? answers.at(-1)?.id ?? null),
    suspended: card.suspended ? 1 : 0,
    flags: card.flag,
    modified_at: card.modifiedAt,
    anki_id: card.id,
  };
}
