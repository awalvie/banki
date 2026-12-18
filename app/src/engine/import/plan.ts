import { BrokenFile } from "../apkg/errors";
import { mediaNamesIn, mediaRefs, renameMediaIn, safeMediaName } from "../apkg/media";
import type { ReadCard, ReadCollection, ReadDeck, ReadNoteType, ReadReview } from "../apkg/types";
import { COVERS, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY } from "../engine";
import { SCHEDULE_COLUMNS } from "../review";
import { insertRows, sql, updateRows, type Row, type RowUpdate } from "../rows";
import type { MediaFile } from "../media";
import type { Statement } from "../store";
import { answersOf } from "./answers";
import { cardKey, type Existing } from "./existing";
import type { Memory } from "./memory";
import { noteKindOf, type NoteKind } from "./note-kind";
import type { ImportedDeck, UpdateCounts } from "./types";

const CARD_BATCH = 1000;

export interface Plan {
  /** The whole write, in order. Run it as one transaction. */
  statements: Statement[];
  /** The decks of the file, in order. A deck that was already here has its `id`; the others have a `key` and SQLite gives them an id. */
  decks: (Omit<ImportedDeck, "id"> & { id?: number; key: string })[];
  /** Each note's guid with the name of the deck of its first card, to tell the user what is already here. */
  noteDecks: [guid: string, deck: string][];
  /** Set for an update. */
  update?: UpdateCounts;
}

export interface PlanContext {
  now: number;
  /** A key that no other import has. The decks of this import carry it, so the write finds them again by it, not by their ids. */
  importKey: string;
  /** How many decks banki has, so the new decks carry on the cover order. */
  existingDecks: number;
  replay: (log: ReadReview[]) => Memory | null;
  /** Called every thousand cards. It may wait, so a cancel can get in. */
  tick: (done: number, total: number) => Promise<void>;
  /**
   * "Keep both": give every note a new guid, so it cannot meet the notes that are already here, and
   * name a top-level deck that is here "<name> (2)", or the next free number. `deckNames` are the live decks.
   */
  keepBoth?: { deckNames: string[] };
  /** The bytes banki holds for the media names of the file. A name with other bytes is renamed, as Anki does. */
  mediaHere?: Map<string, MediaFile>;
  /** Set for an update: what banki holds. Notes, cards and decks that are there are changed, not made again. */
  existing?: Existing;
}

const hex = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as Uint8Array<ArrayBuffer>)), (b) => b.toString(16).padStart(2, "0")).join("");

const MAX_MEDIA_NAME = 120;

/** foo.jpg becomes foo-<sha1>.jpg. Anki's `add_hash_suffix_to_file_stem` (`rslib/src/media/files.rs` L219-226), without its byte-exact truncation. */
const withHash = (name: string, hash: string) => {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot === -1 ? [name, ""] : [name.slice(0, dot), name.slice(dot + 1).slice(0, 10)];
  return `${stem.slice(0, MAX_MEDIA_NAME - 41 - ext.length - 2)}-${hash}.${ext}`;
};

/** Anki leaves the files whose name starts with `_` or `latex-` as they are when the name is taken (`apkg/import/media.rs` L143-145). */
const isStatic = (name: string) => name.startsWith("_") || name.startsWith("latex-");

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
};

/** Every deck of the tree, parents first. A parent that only shows in a sub-deck's name is a deck too. */
function flattenDecks(decks: ReadDeck[], parent: PlannedDeck | null = null, out: PlannedDeck[] = []): PlannedDeck[] {
  for (const deck of decks) {
    const path = parent ? `${parent.path}::${deck.name}` : deck.name;
    const planned = { ankiId: deck.id, name: deck.name, path, parent: parent ? out.indexOf(parent) : null };
    if (!deck.isEmptyDefault) out.push(planned);
    flattenDecks(deck.children, deck.isEmptyDefault ? parent : planned, out);
  }
  return out;
}

/** The key of deck number `i` of this import. */
const deckKey = (importKey: string, i: number) => `${importKey}:${i}`;

const base64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

/** Anki's note type, kept whole so a later export can write it back. */
const sourceOf = (type: ReadNoteType) =>
  JSON.stringify({
    id: type.id,
    name: type.name,
    kind: type.kind,
    fields: type.fields,
    templates: type.templates,
    css: type.css,
    originalStockKind: type.source.originalStockKind,
    config: base64(type.source.config),
  });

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
  const { existing } = ctx;
  const flat = flattenDecks(col.decks);
  const pathOf = ctx.keepBoth ? keepBothNames(flat.map((d) => d.path), ctx.keepBoth.deckNames) : (path: string) => path;
  const deckIndex = new Map(flat.flatMap((d, i) => (d.ankiId === null ? [] : [[d.ankiId, i] as const])));

  const noteTypes = new Map(col.noteTypes.map((t) => [t.id, t]));
  const notes = new Map(col.notes.map((n) => [n.id, n]));

  // An update puts a deck of the file where its notes are already: the deck the user has now, even a renamed one.
  // A deck with no note here is the deck with the same name, if there is one.
  const known = flat.map(() => undefined as Existing["decks"][number] | undefined);
  if (existing) {
    for (const card of col.cards) {
      const at = deckIndex.get(card.deckId);
      const guid = notes.get(card.noteId)?.guid;
      const here = at !== undefined && guid !== undefined ? existing.cards.get(cardKey(guid, card.template)) : undefined;
      if (at !== undefined && !known[at]) known[at] = existing.decks.find((d) => d.id === here?.deckId);
    }
    flat.forEach((d, i) => (known[i] ??= existing.decks.find((x) => x.path === d.path)));
  }
  // Only the decks that are not here yet are made. They take the covers in order.
  const made = flat.filter((_, i) => !known[i]);
  const decks = flat.map((d, i) => {
    const deck = known[i];
    // Keep both renames the top deck only, so its sub-decks go under "Norsk (2)".
    const path = deck?.path ?? pathOf(d.path);
    return { ...d, path, name: deck?.name ?? (d.parent === null ? path : d.name), known: deck, cover: deck?.cover ?? COVERS[(ctx.existingDecks + made.indexOf(d)) % COVERS.length] };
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
  const textChanged = new Set<string>();
  const skipped = new Set<string>();
  /** The media names the notes that are written use. */
  const used = new Set<string>();
  const noteDecks: Plan["noteDecks"] = [];
  const seenNotes = new Set<number>();
  const cardRows: Row[] = [];
  const reviewRows: Row[] = [];

  for (const card of col.cards) {
    const note = notes.get(card.noteId);
    const type = note && noteTypes.get(note.noteTypeId);
    const at = deckIndex.get(card.deckId);
    if (!note || !type || at === undefined) throw new BrokenFile(`Card ${card.id} points at something the file does not hold.`);
    if (!kinds.has(type.id)) kinds.set(type.id, noteKindOf(type));
    const kind = kinds.get(type.id)!;

    if (!seenNotes.has(note.id)) {
      seenNotes.add(note.id);
      guids.set(note.id, ctx.keepBoth ? crypto.randomUUID() : note.guid);
      noteDecks.push([note.guid, flat[at].path]);
      const fields = renames.size > 0 ? note.fields.map((f) => renameMediaIn(f, renames)) : note.fields;
      const row = {
        kind, fields: JSON.stringify(fields), field_names: JSON.stringify(type.fields),
        tags: JSON.stringify(note.tags), mod: note.modifiedAt, source: sourceOf(type),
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
    const memory = card.state === "new" ? null : (card.memory ?? ctx.replay(log));
    const deckId = decks[at].known?.id ?? sql("(SELECT id FROM deck WHERE import_key = ?)", deckKey(ctx.importKey, at));
    const row = cardRow(card, guid, deckId, memory, log);
    const banki = existing?.cards.get(cardKey(note.guid, card.template));
    // Reviews the card does not have yet: all of them for a new card, the newer ones when the file's progress is taken.
    let fresh = log;
    if (banki === undefined) {
      cardRows.push(row);
      counts.added++;
    } else {
      // Anki never updates a card; banki takes the file's progress when it is newer than its own.
      const newer = Math.max(card.modifiedAt, Number(row.last_review ?? 0)) > banki.progressAt;
      if (newer) cardUpdates.push({ set: Object.fromEntries(PROGRESS.map((c) => [c, row[c]])), where: { note_id: row.note_id, ord: card.template } });
      if (newer || textChanged.has(note.guid)) counts.updated++;
      else counts.kept++;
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
    if (kind === "other") s.cannotShow++;
    for (const field of note.fields) {
      const { images, sounds } = mediaRefs(field);
      for (const name of [...images, ...sounds]) if (media.has(name)) s.media.add(name);
      for (const name of images) if (!media.has(name)) s.missingImages.add(name);
      for (const name of sounds) if (!media.has(name)) s.missingSounds.add(name);
    }
    if (cardRows.length % CARD_BATCH === 0) await ctx.tick(cardRows.length, col.cards.length);
  }

  const statements = [
    ...insertRows("deck", decks.flatMap((d, i) => (d.known ? [] : [{ name: d.name, emoji: DEFAULT_EMOJI, cover: d.cover, new_per_day: DEFAULT_NEW_PER_DAY, created_at: ctx.now, import_key: deckKey(ctx.importKey, i) }]))),
    // A new deck goes under its parent: a deck that was here, or one made just above, found by its key.
    ...decks.flatMap((d, i) => {
      if (d.known || d.parent === null) return [];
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
    ...insertRows("media", [...mediaWrite].filter(([name]) => !renamed.has(name) || used.has(name)).map(([name, bytes]) => ({ name, bytes })), 20),
  ];

  return {
    statements,
    noteDecks,
    update: existing && counts,
    decks: decks.map((d, i) => ({
      id: d.known?.id, key: deckKey(ctx.importKey, i), name: d.path, emoji: d.known?.emoji ?? DEFAULT_EMOJI, cover: d.cover, cards: stats[i].cards, withHistory: stats[i].withHistory,
      media: stats[i].media.size, missingImages: stats[i].missingImages.size, missingSounds: stats[i].missingSounds.size, cannotShow: stats[i].cannotShow,
    })),
  };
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
