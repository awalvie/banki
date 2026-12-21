import { uuid } from "./crypto";
import { insertRows, sql, type Row } from "./rows";
import type { SqlValue, Statement, Store } from "./store";

type Saved = Record<string, SqlValue>;

/**
 * Writes a deleted card back and gives its id. Since the delete, a new card can have taken an id, and an
 * import of the same file can have brought the note back. Then both stay: the deleted card takes a free id
 * and, when its place on the note is filled, a copy of the note with a new guid.
 */
export async function putCardBack(store: Store, card: Saved, note: Saved, log: Saved[]): Promise<number> {
  const [same] = await store.all<{ taken: number }>(
    "SELECT EXISTS (SELECT 1 FROM card WHERE note_id = note.id AND ord = ?) AS taken FROM note WHERE guid = ?",
    [card.ord, note.guid],
  );
  const statements: Statement[] = [];
  let guid = note.guid;
  // The note with this guid takes the card, if it has no card in this place.
  if (!same || same.taken) {
    if (same) guid = uuid();
    const [used] = await store.all("SELECT 1 FROM note WHERE id = ?", [note.id]);
    statements.push(...insertRows("note", [{ ...note, guid, id: used ? null : note.id }]));
  }
  const [{ id }] = await store.all<{ id: number }>(
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM card WHERE id = ?1) THEN (SELECT MAX(id) + 1 FROM card) ELSE ?1 END AS id",
    [card.id],
  );
  const used = new Set(
    (await store.all<{ id: number }>("SELECT id FROM review WHERE id IN (SELECT value FROM json_each(?))", [JSON.stringify(log.map((r) => r.id))])).map((r) => r.id),
  );
  const reviews: Row[] = log.map((r) => ({ ...r, id: used.has(r.id as number) ? null : r.id, card_id: id }));
  // Rows that keep their id go first, so SQLite cannot give one of those ids to a row with none.
  reviews.sort((a, b) => Number(a.id === null) - Number(b.id === null));
  statements.push(...insertRows("card", [{ ...card, id, note_id: sql("(SELECT id FROM note WHERE guid = ?)", guid) }]), ...insertRows("review", reviews));
  await store.batch(statements);
  return id;
}
