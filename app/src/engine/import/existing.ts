import type { ReadCollection } from "../apkg/types";
import type { CoverId, EmojiId } from "../engine";
import type { Store } from "../store";

/** What banki already holds of a file: the rows an update compares with. */
export interface Existing {
  /** The live decks, oldest first. */
  decks: { id: number; name: string; emoji: EmojiId; cover: CoverId }[];
  notes: Map<string, { kind: string; fields: string; mod: number }>;
  cards: Map<string, ExistingCard>;
}

export interface ExistingCard {
  deckId: number;
  /** The time of the card's progress: the newer of its last change and its last review. */
  progressAt: number;
  /** The time of its newest review row, 0 for none. */
  latestReview: number;
}

export const cardKey = (guid: string, ord: number) => `${guid}#${ord}`;

const PER_QUERY = 500;

export async function loadExisting(store: Store, col: ReadCollection): Promise<Existing> {
  const decks = await store.all<Existing["decks"][number]>("SELECT id, name, emoji, cover FROM live_deck ORDER BY id");
  const existing: Existing = { decks, notes: new Map(), cards: new Map() };
  const guids = col.notes.map((n) => n.guid);
  for (let at = 0; at < guids.length; at += PER_QUERY) {
    const chunk = guids.slice(at, at + PER_QUERY);
    const marks = chunk.map(() => "?").join(", ");
    for (const n of await store.all<{ guid: string; kind: string; fields: string; mod: number }>(`SELECT guid, kind, fields, mod FROM note WHERE guid IN (${marks})`, chunk)) {
      existing.notes.set(n.guid, n);
    }
    const cards = await store.all<{ guid: string; ord: number; deck_id: number; progress_at: number; latest_review: number }>(
      `SELECT note.guid, card.ord, card.deck_id, MAX(COALESCE(card.modified_at, 0), COALESCE(card.last_review, 0)) AS progress_at,
         COALESCE((SELECT MAX(reviewed_at) FROM review WHERE review.card_id = card.id), 0) AS latest_review
       FROM card JOIN note ON note.id = card.note_id WHERE note.guid IN (${marks})`,
      chunk,
    );
    for (const c of cards) existing.cards.set(cardKey(c.guid, c.ord), { deckId: c.deck_id, progressAt: c.progress_at, latestReview: c.latest_review });
  }
  return existing;
}
