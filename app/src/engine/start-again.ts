import { SCHEDULE_COLUMNS } from "./review";
import { insertRows } from "./rows";
import type { Schedule } from "./schedule";
import type { SqlValue, Statement, Store } from "./store";

/** Cards that were just made new again. `undo` puts each back where it was. */
export type RestartedCards = { count: number; undo(): Promise<void> };

const KEYS = SCHEDULE_COLUMNS.split(", ") as (keyof Schedule)[];

/** The card `id`, only while it still has the schedule `s`. */
const still = (id: number, s: Schedule): { sql: string; params: SqlValue[] } => ({
  sql: `id = ? AND ${KEYS.map((k) => `${k} IS ?`).join(" AND ")}`,
  params: [id, ...KEYS.map((k) => s[k])],
});

const write = (id: number, from: Schedule, to: Schedule): Statement => {
  const where = still(id, from);
  return { sql: `UPDATE card SET ${KEYS.map((k) => `${k} = ?`).join(", ")} WHERE ${where.sql}`, params: [...KEYS.map((k) => to[k]), ...where.params] };
};

/**
 * Anki's "Forget" (ADR 0017): the card is new again, with no due time and no memory. Its history, the counts of
 * reviews and lapses, its place in the line of new cards, its star and its pause stay. The log gets Anki's own
 * reset row (`rslib/src/revlog/mod.rs`, a manual row with ease 0), which also says where the memory starts from.
 * The row keeps the schedule it took away (`before`). A card that is new stays as it is.
 */
export async function startAgain(store: Store, cardIds: number[], now: number): Promise<RestartedCards> {
  const cards = await store.all<Schedule & { id: number }>(
    `SELECT id, ${SCHEDULE_COLUMNS} FROM card WHERE state != 'new' AND id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(cardIds)],
  );
  const changes = cards.map(({ id, ...was }) => ({
    id,
    was,
    fresh: { ...was, state: "new" as const, due: null, stability: null, difficulty: null, step: 0, last_review: null, modified_at: now },
  }));
  if (changes.length > 0) {
    await store.batch([
      ...insertRows("review", changes.map(({ id, was }) => ({ card_id: id, reviewed_at: now, rating: 0, kind: "reset", duration_ms: 0, before: JSON.stringify(was) }))),
      ...changes.map(({ id, was, fresh }) => write(id, was, fresh)),
    ]);
  }
  return {
    count: changes.length,
    async undo() {
      // The row goes only with its card: a card that was rated since keeps both.
      await store.batch(changes.flatMap(({ id, was, fresh }) => {
        const card = still(id, fresh);
        return [
          { sql: `DELETE FROM review WHERE card_id = ? AND reviewed_at = ? AND kind = 'reset' AND EXISTS (SELECT 1 FROM card WHERE ${card.sql})`, params: [id, now, ...card.params] },
          write(id, fresh, was),
        ];
      }));
    },
  };
}
