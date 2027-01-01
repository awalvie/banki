import { daysAhead } from "./day";
import { RATINGS, type Rating, type Schedule } from "./schedule";
import { SCHEDULE_COLUMNS } from "./review";
import type { Store } from "./store";

/** The next step a rating gave: minutes for a learning step, else whole study days. */
export type NextStep = { minutes: number } | { days: number };

export type HistoryEntry = { at: number } & (
  | { what: "rated"; rating: Rating; /** null: the log does not say. */ next: NextStep | null }
  /** Start again, or Anki's "Forget". */
  | { what: "restarted" }
  /** The person knew the card already (`Run.know`). */
  | { what: "known" }
  /** Anki's "Set due date". */
  | { what: "byHand" }
);

const stepOf = (after: Schedule, at: number): NextStep | null => {
  if (after.due === null) return null;
  const learning = after.state === "learning" || after.state === "relearning";
  return learning && after.due - at < 86_400_000 ? { minutes: (after.due - at) / 60_000 } : { days: daysAhead(after.due, at) };
};

/**
 * The review log of a card, newest first. A row keeps the schedule before it (`before`), so the step that a rating
 * gave is in the next row, or else in the card. It is taken only from a schedule whose last review is that rating.
 * Rows from Anki keep no schedule. A reschedule by Anki's own machine (rows with no rating and kind "rescheduled",
 * `RevlogReviewKind` in `rslib/src/revlog/mod.rs`) is left out.
 */
export async function cardHistory(store: Store, cardId: number): Promise<HistoryEntry[]> {
  const rows = await store.all<{ reviewed_at: number; rating: number; kind: string; before: string | null }>(
    "SELECT reviewed_at, rating, kind, before FROM review WHERE card_id = ? ORDER BY reviewed_at, id",
    [cardId],
  );
  const [card] = await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [cardId]);
  const befores = rows.map((r) => (r.before === null ? null : (JSON.parse(r.before) as Schedule)));
  return rows
    .flatMap((row, i): HistoryEntry[] => {
      const at = row.reviewed_at;
      if (row.rating > 0) {
        const after = i + 1 < rows.length ? befores[i + 1] : card;
        return [{ at, what: "rated", rating: RATINGS[row.rating - 1], next: after && after.last_review === at ? stepOf(after, at) : null }];
      }
      if (row.kind === "reset") return [{ at, what: "restarted" }];
      if (row.kind === "known") return [{ at, what: "known" }];
      return row.kind === "manual" ? [{ at, what: "byHand" }] : [];
    })
    .reverse();
}
