/*
 * The flag `card.shows`: can banki show this card? (ADR 0003.) The counts and the review queue are SQL, but what
 * a card shows comes from its template and is worked out in TypeScript (`sides.ts`). So the answer is stored.
 *
 * 1 = banki can show it, 0 = it cannot, below 0 = not worked out. A new card row starts at -1, and a trigger on
 * `note` sets -1 again when the text or the note type changes. So a write cannot leave an old answer behind.
 * `settleShows` works out what is left, and it runs before each query that reads the flag.
 */
import { canShowRow, type SideRow } from "./sides";
import type { Store } from "./store";

/**
 * A hash of the code that decides (`sides.ts`, `template.ts`, `cloze.ts`, `maths.ts`, `occlusion.ts`, `occlusion-type.ts`). A database with flags from other code
 * works them all out again at the next start. `shows.test.ts` fails when the code changes and this does not.
 */
export const SHOWN_RULES = "0f06b4a6efec";

/** Cards worked out in one write. */
const BATCH = 2000;

/** Forget every flag that came from other rules. Run it once, when the database opens. */
export async function checkShownRules(store: Store): Promise<void> {
  const [same] = await store.all("SELECT 1 FROM shown_rules WHERE rules = ?", [SHOWN_RULES]);
  if (same) return;
  await store.batch([
    { sql: "UPDATE card SET shows = -1" },
    { sql: "INSERT OR REPLACE INTO shown_rules (id, rules) VALUES (1, ?)", params: [SHOWN_RULES] },
  ]);
}

/** A note that cannot be read counts as "cannot show". One bad card must not keep the deck list from opening. */
const canShow = (row: SideRow & { id: number }): boolean => {
  try {
    return canShowRow(row);
  } catch (e) {
    console.error(`Card ${row.id} cannot be read.`, e);
    return false;
  }
};

/**
 * Work out the flag of each card that has none. With nothing to do, this is one look in an index.
 * A batch is marked -2 before it is read: an edit that comes in between sets -1 again, and then the old answer
 * is not written over it.
 */
export async function settleShows(store: Store): Promise<void> {
  while ((await store.all("SELECT 1 FROM card WHERE shows < 0 LIMIT 1")).length > 0) {
    await store.run(`UPDATE card SET shows = -2 WHERE id IN (SELECT id FROM card WHERE shows < 0 LIMIT ${BATCH})`);
    const rows = await store.all<SideRow & { id: number }>(
      `SELECT card.id, card.ord, note.kind, note.fields, note.field_names, note.tags,
         json_extract(note.source, '$.kind', '$.originalStockKind', '$.templates') AS note_type
       FROM card JOIN note ON note.id = card.note_id WHERE card.shows < 0 AND card.shows = -2`,
    );
    const yes: number[] = [];
    const no: number[] = [];
    // Nothing to work out, so nothing would change: stop instead of asking for ever.
    if (rows.length === 0) return;
    for (const row of rows) (canShow(row) ? yes : no).push(row.id);
    const set = (shows: number, ids: number[]) => ({ sql: "UPDATE card SET shows = ? WHERE shows = -2 AND id IN (SELECT value FROM json_each(?))", params: [shows, JSON.stringify(ids)] });
    await store.batch([set(1, yes), set(0, no)]);
  }
}
