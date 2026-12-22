import type { ImportMade } from "./import/types";
import { removeUnused } from "./media";
import type { Store } from "./store";

/**
 * A card of the import was rated, or started again, in banki. Such a row keeps the schedule before it (`before`);
 * a row from the file does not.
 */
const REVIEWED = "EXISTS (SELECT 1 FROM review WHERE before IS NOT NULL AND card_id IN (SELECT value FROM json_each(?)))";

/** The import can be taken back: some of its cards are in a live deck, and none was reviewed. */
export async function canUndoImport(store: Store, made: ImportMade): Promise<boolean> {
  const cards = JSON.stringify(made.cards);
  const [row] = await store.all<{ can: number }>(
    `SELECT EXISTS (SELECT 1 FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE card.id IN (SELECT value FROM json_each(?))) AND NOT ${REVIEWED} AS can`,
    [cards, cards],
  );
  return row.can === 1;
}

/**
 * Takes back what a new import added: its cards (and with them their notes and review rows), its decks, and its files
 * that nothing else uses. A deck with a card or a sub-deck of your own stays, and so do the decks above it.
 * false: a card of it was reviewed, and nothing changed.
 */
export async function undoImport(store: Store, made: ImportMade): Promise<boolean> {
  if (!(await canUndoImport(store, made))) return false;
  const cards = JSON.stringify(made.cards);
  const decks = JSON.stringify(made.decks);
  // One transaction. The check is in each statement too: a rating can come in between.
  await store.batch([
    { sql: `DELETE FROM card WHERE id IN (SELECT value FROM json_each(?)) AND NOT ${REVIEWED}`, params: [cards, cards] },
    {
      sql: `WITH RECURSIVE made(id) AS (SELECT value FROM json_each(?)),
          kept(id) AS (
            SELECT id FROM deck WHERE id IN made AND (EXISTS (SELECT 1 FROM card WHERE card.deck_id = deck.id)
              OR EXISTS (SELECT 1 FROM deck child WHERE child.parent_id = deck.id AND child.id NOT IN made))
            UNION SELECT deck.parent_id FROM deck JOIN kept ON deck.id = kept.id WHERE deck.parent_id IS NOT NULL
          )
        DELETE FROM deck WHERE id IN made AND id NOT IN kept AND NOT ${REVIEWED}`,
      params: [decks, cards],
    },
  ]);
  const [left] = await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM card WHERE id IN (SELECT value FROM json_each(?))", [cards]);
  if (left.n > 0) return false;
  await removeUnused(store, made.media);
  return true;
}
