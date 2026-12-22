/** Every card of a deck that banki can show, as rows: for the CSV file and the printed page (ADR 0013). */
import { readSides, type CardPicture, type SideRow } from "./sides";
import { settleShows } from "./shows";
import type { Store } from "./store";
import { DeckNotFound } from "./export/export-apkg";

/** `front` and `back` are what the card shows (HTML). `deck` starts at the deck that was asked for, "Norsk::Verb". */
export type DeckRowOfCard = { front: string; back: string; tags: string[]; deck: string; occlusion?: CardPicture };

/** The cards of the deck and its sub-decks: the deck's own first, then each sub-deck, oldest card first. */
export async function deckRows(store: Store, deckId: number): Promise<DeckRowOfCard[]> {
  await settleShows(store);
  const tree = `WITH RECURSIVE tree(id, path) AS (
    SELECT id, name FROM live_deck WHERE id = ?
    UNION ALL SELECT d.id, tree.path || '::' || d.name FROM live_deck d JOIN tree ON d.parent_id = tree.id
  )`;
  const rows = await store.all<SideRow & { path: string }>(
    `${tree} SELECT tree.path, card.ord, note.kind, note.fields, note.field_names, note.tags,
       json_extract(note.source, '$.kind', '$.originalStockKind', '$.templates') AS note_type,
       (SELECT group_concat(sibling.ord) FROM card sibling WHERE sibling.note_id = card.note_id) AS ords
     FROM tree JOIN card ON card.deck_id = tree.id JOIN note ON note.id = card.note_id
     WHERE card.shows = 1 ORDER BY tree.path, card.id`,
    [deckId],
  );
  if (rows.length === 0 && (await store.all("SELECT 1 FROM live_deck WHERE id = ?", [deckId])).length === 0) throw new DeckNotFound();
  return rows.map((r) => {
    const { front, back, occlusion } = readSides(r);
    return { front, back, tags: JSON.parse(r.tags), deck: r.path, ...(occlusion && { occlusion }) };
  });
}
