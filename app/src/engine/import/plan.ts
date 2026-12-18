import { BrokenFile } from "../apkg/errors";
import { mediaRefs, safeMediaName } from "../apkg/media";
import type { ReadCard, ReadCollection, ReadDeck, ReadNoteType, ReadReview } from "../apkg/types";
import { COVERS, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY } from "../engine";
import { insertRows, sql, type Row } from "../rows";
import type { Statement } from "../store";
import { answersOf } from "./answers";
import type { Memory } from "./memory";
import { noteKindOf, type NoteKind } from "./note-kind";
import type { ImportedDeck } from "./types";

const CARD_BATCH = 1000;

export interface Plan {
  /** The whole write, in order. Run it as one transaction. */
  statements: Statement[];
  /** The decks, in the order the statements make them. No ids yet: SQLite gives them. */
  decks: Omit<ImportedDeck, "id">[];
  /** Each note's guid with the name of the deck of its first card, to tell the user what is already here. */
  noteDecks: [guid: string, deck: string][];
}

export interface PlanContext {
  now: number;
  /** How many decks banki has, so the new decks carry on the cover order. */
  existingDecks: number;
  replay: (log: ReadReview[]) => Memory | null;
  /** Called every thousand cards. It may wait, so a cancel can get in. */
  tick: (done: number, total: number) => Promise<void>;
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
  const decks = flattenDecks(col.decks).map((d, i) => ({ ...d, cover: COVERS[(ctx.existingDecks + i) % COVERS.length] }));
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
      noteDecks.push([note.guid, decks[at].name]);
      noteRows.push({
        guid: note.guid, kind, fields: JSON.stringify(note.fields), field_names: JSON.stringify(type.fields),
        tags: JSON.stringify(note.tags), mod: note.modifiedAt, source: sourceOf(type),
      });
    }

    const log = reviews.get(card.id) ?? [];
    const memory = card.state === "new" ? null : (card.memory ?? ctx.replay(log));
    cardRows.push(cardRow(card, note.guid, decks.length - 1 - at, memory, log));
    for (const r of log) {
      reviewRows.push({
        card_id: sql("(SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE note.guid = ? AND card.ord = ?)", note.guid, card.template),
        reviewed_at: r.id, rating: r.rating, kind: REVIEW_KIND[r.kind], duration_ms: r.timeMs,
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
    ...insertRows("deck", decks.map((d) => ({ name: d.name, emoji: DEFAULT_EMOJI, cover: d.cover, new_per_day: DEFAULT_NEW_PER_DAY, created_at: ctx.now }))),
    ...insertRows("note", noteRows),
    ...insertRows("card", cardRows),
    ...insertRows("review", reviewRows),
    ...insertRows("media", [...media].map(([name, bytes]) => ({ name, bytes })), 20),
  ];

  return {
    statements,
    noteDecks,
    decks: decks.map((d, i) => ({
      name: d.name, emoji: DEFAULT_EMOJI, cover: d.cover, cards: stats[i].cards, withHistory: stats[i].withHistory,
      media: stats[i].media.size, missingImages: stats[i].missingImages.size, missingSounds: stats[i].missingSounds.size, cannotShow: stats[i].cannotShow,
    })),
  };
}

function cardRow(card: ReadCard, guid: string, decksFromEnd: number, memory: Memory | null, log: ReadReview[]): Row {
  const fresh = card.state === "new";
  const answers = answersOf(log);
  return {
    // The decks were just made, so the newest one is the last of them.
    deck_id: sql("(SELECT MAX(id) FROM deck) - ?", decksFromEnd),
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
