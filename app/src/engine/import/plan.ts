import { BrokenFile } from "../apkg/errors";
import { mediaRefs, safeMediaName } from "../apkg/media";
import type { ReadCard, ReadCollection, ReadDeck, ReadNoteType, ReadReview } from "../apkg/types";
import { COVERS, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY } from "../engine";
import { insertRows, sql, type Row } from "../rows";
import type { SqlValue, Statement } from "../store";
import { answersOf } from "./answers";
import { cardKey, type Existing } from "./existing";
import type { Memory } from "./memory";
import { noteKindOf, type NoteKind } from "./note-kind";
import type { ImportedDeck, UpdateCounts } from "./types";

const CARD_BATCH = 1000;

export interface Plan {
  /** The whole write, in order. Run it as one transaction. */
  statements: Statement[];
  /** The decks of the file, in order. A deck that was already here has its `id`; SQLite gives the others theirs. */
  decks: (Omit<ImportedDeck, "id"> & { id?: number })[];
  /** Each note's guid with the name of the deck of its first card, to tell the user what is already here. */
  noteDecks: [guid: string, deck: string][];
  /** Set for an update. */
  update?: UpdateCounts;
}

export interface PlanContext {
  now: number;
  /** How many decks banki has, so the new decks carry on the cover order. */
  existingDecks: number;
  replay: (log: ReadReview[]) => Memory | null;
  /** Called every thousand cards. It may wait, so a cancel can get in. */
  tick: (done: number, total: number) => Promise<void>;
  /** Give every note a new guid, so it cannot meet the notes that are already here ("Keep both"). */
  freshGuids?: boolean;
  /** Set for an update: what banki holds. Notes, cards and decks that are there are changed, not made again. */
  existing?: Existing;
}

/** Every deck of the tree, parents first, with the full name. A parent that only shows in a sub-deck's name is a deck too. */
function flattenDecks(decks: ReadDeck[], parent = ""): { ankiId: number | null; name: string }[] {
  return decks.flatMap((deck) => {
    const name = parent ? `${parent}::${deck.name}` : deck.name;
    return [...(deck.isEmptyDefault ? [] : [{ ankiId: deck.id, name }]), ...flattenDecks(deck.children, name)];
  });
}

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
 * Turns what the reader found into the rows to write. Nothing here touches the store, and no row
 * carries an id of its own: decks, notes and cards are found again by what they are (the newest
 * deck, the guid, the guid with the card's number), so no other write can take an id from the import.
 * The fields stay as Anki wrote them, HTML and all: a later export needs them. Cleaning is for render time.
 */
export async function planImport(col: ReadCollection, ctx: PlanContext): Promise<Plan> {
  const { existing } = ctx;
  const all = flattenDecks(col.decks).map((d) => ({ ...d, known: existing?.decks.get(d.name) }));
  // Only the decks that are not here yet are made. They take the covers in order.
  const made = all.filter((d) => d.known === undefined);
  const decks = all.map((d) => ({ ...d, cover: COVERS[(ctx.existingDecks + made.indexOf(d)) % COVERS.length] }));
  const deckIndex = new Map(decks.flatMap((d, i) => (d.ankiId === null ? [] : [[d.ankiId, i] as const])));
  const stats = decks.map(() => ({ cards: 0, withHistory: 0, cannotShow: 0, media: new Set<string>(), missingImages: new Set<string>(), missingSounds: new Set<string>() }));

  // A name is checked again here, because it becomes a key in the database.
  const media = new Map<string, Uint8Array>();
  for (const [name, bytes] of col.media) {
    const safe = safeMediaName(name);
    if (safe) media.set(safe, bytes);
  }

  const noteTypes = new Map(col.noteTypes.map((t) => [t.id, t]));
  const kinds = new Map<number, NoteKind>();
  const notes = new Map(col.notes.map((n) => [n.id, n]));
  const reviews = new Map<number, ReadReview[]>();
  for (const r of col.reviews) {
    const log = reviews.get(r.cardId);
    if (log) log.push(r);
    else reviews.set(r.cardId, [r]);
  }

  const noteRows: Row[] = [];
  const noteUpdates: Statement[] = [];
  const cardUpdates: Statement[] = [];
  const guids = new Map<number, string>();
  const counts: UpdateCounts = { updated: 0, added: 0, kept: 0 };
  const textChanged = new Set<string>();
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
      guids.set(note.id, ctx.freshGuids ? crypto.randomUUID() : note.guid);
      noteDecks.push([note.guid, decks[at].name]);
      const row: Row = {
        guid: guids.get(note.id)!, kind, fields: JSON.stringify(note.fields), field_names: JSON.stringify(type.fields),
        tags: JSON.stringify(note.tags), mod: note.modifiedAt, source: sourceOf(type),
      };
      const here = existing?.notes.get(note.guid);
      if (!here) noteRows.push(row);
      // Anki takes a note when its `mod` is newer, and skips one whose note type differs (research-apkg.md, section 7).
      else if (note.modifiedAt > here.mod && here.kind === kind) {
        const { guid, ...set } = row;
        noteUpdates.push({ sql: `UPDATE note SET ${Object.keys(set).map((c) => `${c} = ?`).join(", ")} WHERE guid = ?`, params: [...Object.values(set) as SqlValue[], guid as string] });
        if (here.fields !== row.fields) textChanged.add(note.guid);
      }
    }
    const guid = guids.get(note.id)!;

    const log = reviews.get(card.id) ?? [];
    const memory = card.state === "new" ? null : (card.memory ?? ctx.replay(log));
    const deckId = decks[at].known ?? sql("(SELECT MAX(id) FROM deck) - ?", made.length - 1 - made.indexOf(all[at]));
    const row = cardRow(card, guid, deckId, memory, log);
    const banki = existing?.cards.get(cardKey(note.guid, card.template));
    if (banki === undefined) {
      cardRows.push(row);
      counts.added++;
      for (const r of log) {
        reviewRows.push({
          card_id: sql("(SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE note.guid = ? AND card.ord = ?)", guid, card.template),
          reviewed_at: r.id, rating: r.rating, kind: REVIEW_KIND[r.kind], duration_ms: r.timeMs,
        });
      }
    } else {
      // Anki never updates a card; banki takes the file's progress when it is newer than its own.
      const newer = Math.max(card.modifiedAt, Number(row.last_review ?? 0)) > banki;
      if (newer) cardUpdates.push(progressUpdate(row, guid, card.template));
      if (newer || textChanged.has(note.guid)) counts.updated++;
      else counts.kept++;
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
    ...insertRows("deck", decks.filter((d) => d.known === undefined).map((d) => ({ name: d.name, emoji: DEFAULT_EMOJI, cover: d.cover, new_per_day: DEFAULT_NEW_PER_DAY, created_at: ctx.now }))),
    ...insertRows("note", noteRows),
    ...noteUpdates,
    ...insertRows("card", cardRows),
    ...cardUpdates,
    ...insertRows("review", reviewRows),
    // A file that is imported again brings the same names. The media that is there stays.
    ...insertRows("media", [...media].map(([name, bytes]) => ({ name, bytes })), 20, true),
  ];

  return {
    statements,
    noteDecks,
    update: existing && counts,
    decks: decks.map((d, i) => ({
      id: d.known, name: d.name, emoji: DEFAULT_EMOJI, cover: d.cover, cards: stats[i].cards, withHistory: stats[i].withHistory,
      media: stats[i].media.size, missingImages: stats[i].missingImages.size, missingSounds: stats[i].missingSounds.size, cannotShow: stats[i].cannotShow,
    })),
  };
}

/** The progress columns of a card that is already here, from the file's row. */
const PROGRESS = ["state", "due", "position", "stability", "difficulty", "reps", "lapses", "last_review", "modified_at"];

function progressUpdate(row: Row, guid: string, ord: number): Statement {
  return {
    sql: `UPDATE card SET ${PROGRESS.map((c) => `${c} = ?`).join(", ")} WHERE note_id = (SELECT id FROM note WHERE guid = ?) AND ord = ?`,
    params: [...PROGRESS.map((c) => row[c] as SqlValue), guid, ord],
  };
}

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
    last_review: fresh ? null : (card.lastReviewedAt ?? answers.at(-1)?.id ?? null),
    suspended: card.suspended ? 1 : 0,
    flags: card.flag,
    modified_at: card.modifiedAt,
    anki_id: card.id,
  };
}
