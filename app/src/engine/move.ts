import { ancestors } from "./tree-sql";
import { putCardsBack, saveCards } from "./put-card-back";
import type { Store } from "./store";

/**
 * Writes on many cards and on the deck tree. Each one is one transaction, and gives back how to undo it.
 * The ids go to SQLite as one JSON array, so any number of them is one parameter.
 */

export const NO_DECK = "There is no deck with that id.";
export const INSIDE_ITSELF = "A deck can't go inside itself.";

const liveDecks = async (store: Store, ids: number[]) =>
  (await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM live_deck WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(ids)]))[0].n === ids.length;

/** Puts the cards in the deck. Only the deck changes: schedule, history, pause, flags and place in line stay. */
export async function moveCards(store: Store, cardIds: number[], deckId: number) {
  if (!(await liveDecks(store, [deckId]))) throw new Error(NO_DECK);
  // The note too: after a delete, a new card can take the id of a moved one.
  const from = await store.all<{ id: number; note_id: number; deck_id: number }>(
    "SELECT card.id, card.note_id, card.deck_id FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE card.id IN (SELECT value FROM json_each(?)) AND card.deck_id != ? ORDER BY card.id",
    [JSON.stringify(cardIds), deckId],
  );
  const ids = from.map((c) => c.id);
  await store.run("UPDATE card SET deck_id = ? WHERE id IN (SELECT value FROM json_each(?))", [deckId, JSON.stringify(ids)]);
  return {
    ids,
    async undo() {
      const decks = [...new Set(from.map((c) => c.deck_id))];
      if (!(await liveDecks(store, decks))) throw new Error(NO_DECK);
      // One statement for each deck the cards came from. A join with the JSON list reads it once for each card.
      await store.batch(decks.map((was) => ({
        sql: "UPDATE card SET deck_id = ? WHERE deck_id = ? AND (id, note_id) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))",
        params: [was, deckId, JSON.stringify(from.filter((c) => c.deck_id === was).map((c) => [c.id, c.note_id]))],
      })));
    },
  };
}

/** Deletes the cards, and a note with no card left. Undo writes every row back as it was. */
export async function deleteCards(store: Store, cardIds: number[]) {
  const saved = await saveCards(store, cardIds);
  // A trigger removes a note when its last card goes, and the reviews go with the card.
  await store.run("DELETE FROM card WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(saved.cards.map((c) => c.id))]);
  return {
    count: saved.cards.length,
    /** Gives the ids of the cards that came back. A card takes a new id when its old one is in use. */
    async undo() {
      if (!(await liveDecks(store, [...new Set(saved.cards.map((c) => c.deck_id as number))]))) throw new Error(NO_DECK);
      return putCardsBack(store, saved);
    },
  };
}

/**
 * The name a deck takes in `parentId`: its own, or "<name> (2)", or the next free number, as an import does it.
 * `self` is the deck that moves or is renamed.
 */
export async function freeName(store: Store, name: string, parentId: number | null, max: number, self: number | null = null): Promise<string> {
  const used = new Set(
    (await store.all<{ name: string }>("SELECT name FROM live_deck WHERE parent_id IS ? AND id IS NOT ?", [parentId, self])).map((d) => d.name),
  );
  if (!used.has(name)) return name;
  for (let n = 2; ; n++) {
    const end = ` (${n})`;
    const next = name.slice(0, max - end.length).trimEnd() + end;
    if (!used.has(next)) return next;
  }
}

/** Puts a deck, with its sub-decks, in another deck, or at the top (`null`). */
export async function moveDeck(store: Store, id: number, parentId: number | null, maxName: number) {
  const [was] = await store.all<{ name: string; parent_id: number | null }>("SELECT name, parent_id FROM live_deck WHERE id = ?", [id]);
  if (!was || (parentId !== null && !(await liveDecks(store, [parentId])))) throw new Error(NO_DECK);
  /** Moves the deck, unless the new parent is the deck or a deck below it. One statement, so no loop can be made. */
  const place = async (parent: number | null, name: string) => {
    const moved = await store.all(
      `WITH RECURSIVE ${ancestors()}
       UPDATE deck SET parent_id = ?, name = ? WHERE id = ? AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM above WHERE above.id = ?) RETURNING id`,
      [parent, parent, name, id, id],
    );
    if (moved.length === 0) throw new Error(INSIDE_ITSELF);
  };
  if (was.parent_id !== parentId) await place(parentId, await freeName(store, was.name, parentId, maxName, id));
  return {
    async undo() {
      if (was.parent_id !== null && !(await liveDecks(store, [was.parent_id]))) throw new Error(NO_DECK);
      await place(was.parent_id, await freeName(store, was.name, was.parent_id, maxName, id));
    },
  };
}
