import { dayStartAfter, studyDaySql } from "./day";
import { settleShows } from "./shows";
import type { SqlValue, Store } from "./store";
import { subtree } from "./tree-sql";

/** How many study days Progress looks ahead and back, today included. See ADR 0010. */
export const PROGRESS_DAYS = 30;
/** With fewer reviews of known cards than this, a percentage says nothing. */
export const MIN_REVIEWS = 20;
/** A card with an interval of this many days or more is "known for longer". Anki calls it mature. */
export const LONG_DAYS = 21;

/** A study day is given by its start (4 am local, UTC ms). */
export type Progress = {
  /** Cards known now that are due on each day, today first. Today holds the overdue ones. No new or paused cards. */
  coming: { day: number; cards: number }[];
  /** Reviews of known cards in the last days, and how many of them were not Again. */
  recall: { reviews: number; passed: number };
  /** Every card, by where it stands. A paused card is only in `paused`. `short` and `long`: the interval of a known card. */
  stages: { new: number; learning: number; short: number; long: number; paused: number };
  /** The last days, oldest first, today last: cards answered (each once a day) and the time the answers took. */
  done: { day: number; cards: number; ms: number }[];
};

/** Which day a time is in: the number of `starts` after the first that it has passed. The numbers are ours, so they go in the SQL. */
const dayOf = (column: string, starts: number[]) => `CASE ${starts.slice(1).map((end, i) => `WHEN ${column} < ${end} THEN ${i}`).join(" ")} END`;

/**
 * The progress of one deck and its sub-decks, or of all decks. Cards in deleted decks and cards banki cannot show
 * are left out, with their history.
 */
export async function readProgress(store: Store, now: number, deckId?: number): Promise<Progress> {
  await settleShows(store);
  const scope: { with: string; sql: string; params: SqlValue[] } =
    deckId === undefined
      ? { with: "", sql: "card.shows = 1 AND card.deck_id IN (SELECT id FROM live_deck)", params: [] }
      : { with: `WITH RECURSIVE ${subtree()}`, sql: "card.shows = 1 AND card.deck_id IN (SELECT id FROM tree)", params: [deckId] };
  if (deckId !== undefined && !(await store.all("SELECT 1 FROM live_deck WHERE id = ?", [deckId])).length) throw new Error("There is no deck with that id.");
  const read = <T>(sql: string, params: SqlValue[] = []) => store.all<T>(`${scope.with} ${sql}`, [...scope.params, ...params]);

  /** The starts of the days, one more than there are days, so the last day has an end. */
  const starts = (first: number) => Array.from({ length: PROGRESS_DAYS + 1 }, (_, i) => dayStartAfter(now, first + i));
  const ahead = starts(0);
  const back = starts(1 - PROGRESS_DAYS);

  const stages = { new: 0, learning: 0, short: 0, long: 0, paused: 0 };
  for (const row of await read<{ stage: keyof typeof stages; n: number }>(
    `SELECT CASE
         WHEN card.suspended = 1 THEN 'paused'
         WHEN card.state = 'new' THEN 'new'
         WHEN card.state IN ('learning', 'relearning') THEN 'learning'
         WHEN ${studyDaySql("card.due")} - ${studyDaySql("COALESCE(card.last_review, card.modified_at, card.created_at)")} >= ${LONG_DAYS} THEN 'long'
         ELSE 'short'
       END AS stage, COUNT(*) AS n
     FROM card WHERE ${scope.sql} GROUP BY stage`,
  ))
    stages[row.stage] = row.n;

  const coming = ahead.slice(0, -1).map((day) => ({ day, cards: 0 }));
  for (const row of await read<{ i: number; n: number }>(
    `SELECT ${dayOf("card.due", ahead)} AS i, COUNT(*) AS n FROM card
     WHERE ${scope.sql} AND card.suspended = 0 AND card.state <> 'new' AND card.due < ? GROUP BY i`,
    [ahead[PROGRESS_DAYS]],
  ))
    coming[row.i].cards = row.n;

  /** The answers of the window. A row with rating 0 is a change by hand, not an answer. */
  const answers = `FROM review JOIN card ON card.id = review.card_id
     WHERE ${scope.sql} AND review.rating > 0 AND review.reviewed_at >= ? AND review.reviewed_at < ?`;
  const window = [back[0], back[PROGRESS_DAYS]];

  const done = back.slice(0, -1).map((day) => ({ day, cards: 0, ms: 0 }));
  for (const row of await read<{ i: number; cards: number; ms: number }>(
    `SELECT ${dayOf("review.reviewed_at", back)} AS i, COUNT(DISTINCT review.card_id) AS cards, SUM(review.duration_ms) AS ms ${answers} GROUP BY i`,
    window,
  ))
    done[row.i] = { day: back[row.i], cards: row.cards, ms: row.ms };

  // Anki's true retention (ADR 0010). `review` and `filtered` (before its day) are the answers to a known card.
  const [recall] = await read<{ reviews: number; passed: number }>(
    `SELECT COUNT(*) AS reviews, COALESCE(SUM(review.rating > 1), 0) AS passed ${answers} AND review.kind IN ('review', 'filtered')`,
    window,
  );

  return { coming, recall, stages, done };
}
