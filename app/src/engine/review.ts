import type { Card, Clock } from "./engine";
import { dayStart, nextDayStart } from "./day";
import { RATINGS, type Rating, type Schedule, type Scheduler } from "./schedule";
import type { SqlValue, Statement, Store } from "./store";

/** Cards in (re)learning that fall due this soon show now, when no other card is waiting. */
const LEARN_AHEAD_MS = 20 * 60_000;
/** Time spent on one card counts for at most this long. A card left open is not a long review. */
const MAX_ANSWER_MS = 60_000;

/** A review run of one deck: the cards that are due, and the new cards that are left for today. */
export interface Run {
  deckId: number;
  /** The card to review now. null when the run is over. */
  current(): Card | null;
  /** Cards still to review, the current one too. */
  cardsLeft(): number;
  /** Time from now to the next review, in ms, for each rating. null when the run is over. */
  intervals(): Record<Rating, number> | null;
  /** The cards rated in this run and the time spent on them. Undo takes a card off both. */
  summary(): { cards: number; ms: number };
  canUndo(): boolean;
  /** Save a rating at once. A card that is still due soon comes back later in the run. */
  rate(rating: Rating): Promise<void>;
  /** Take back the last rating, back to the start of the run. null when there is none. */
  undo(): Promise<{ rating: Rating; card: Card } | null>;
  /** Leave the current card for later: no rating, no change. It is not shown again in this run. */
  skip(): Promise<void>;
  /** Read the current card again, after an edit. A card that is gone is dropped. */
  refresh(): Promise<void>;
}

const NO_DECK = "There is no deck with that id.";
const SCHEDULE_COLUMNS = "state, due, stability, difficulty, reps, lapses, step, last_review, modified_at";

/** The cards that are due now: reviews due before the day ends, learning cards due within the look-ahead. Never a paused card. */
const dueCondition = (now: number): { sql: string; params: SqlValue[] } => ({
  sql: `card.suspended = 0 AND ((card.state = 'review' AND card.due < ?) OR (card.state IN ('learning', 'relearning') AND card.due < ?))`,
  params: [nextDayStart(now), now + LEARN_AHEAD_MS],
});

/** The first review of a new card is the day it was introduced. Undo deletes that row, so it gives the card back. */
const introducedToday = (deck: string) =>
  `(SELECT COUNT(*) FROM review JOIN card introduced ON introduced.id = review.card_id
    WHERE introduced.deck_id = ${deck} AND review.reviewed_at >= ? AND json_extract(review.before, '$.state') = 'new')`;

/** The count columns for a deck row: `due_count`, `new_available` and `introduced`. */
export const deckCounts = (now: number): { sql: string; params: SqlValue[] } => {
  const due = dueCondition(now);
  return {
    sql: `(SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id AND ${due.sql}) AS due_count,
          (SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id AND card.suspended = 0 AND card.state = 'new') AS new_available,
          ${introducedToday("deck.id")} AS introduced`,
    params: [...due.params, dayStart(now)],
  };
};

/** How many new cards the deck lets in today, as far as the cards go. */
export const newToday = (perDay: number, introduced: number, available: number) => Math.max(0, Math.min(perDay - introduced, available));

const updateSchedule = (id: number, s: Schedule): Statement => ({
  sql: `UPDATE card SET state = ?, due = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?, step = ?, last_review = ?, modified_at = ? WHERE id = ?`,
  params: [s.state, s.due, s.stability, s.difficulty, s.reps, s.lapses, s.step, s.last_review, s.modified_at, id],
});

const KIND: Record<Schedule["state"], string> = { new: "learn", learning: "learn", review: "review", relearning: "relearn" };

type Shown = { card: Card; schedule: Schedule; outcomes: Record<Rating, Schedule>; shownAt: number };
type Done = { reviewId: number; cardId: number; rating: Rating; before: Schedule; ms: number };

export function createReviews({ store, clock, scheduler, getCard }: { store: Store; clock: Clock; scheduler: Scheduler; getCard: (id: number) => Promise<Card | null> }) {
  const ids = async (sql: string, params: SqlValue[]) => (await store.all<{ id: number }>(sql, params)).map((r) => r.id);

  async function makeRun(deckId: number, queue: number[]): Promise<Run> {
    let shown: Shown | null = null;
    const done: Done[] = [];
    // Calls run one after the other, so a double key press cannot rate two cards.
    let chain: Promise<unknown> = Promise.resolve();
    const serial = <T>(work: () => Promise<T>): Promise<T> => {
      const result = chain.then(work);
      chain = result.catch(() => undefined);
      return result;
    };

    /** Show the first card in the queue. A card that is gone from the store is dropped. */
    const load = async () => {
      while (queue.length > 0) {
        const id = queue[0];
        const card = await getCard(id);
        const [row] = card ? await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]) : [];
        if (!card || !row) {
          queue.shift();
          continue;
        }
        const now = clock.now();
        shown = { card, schedule: row, outcomes: scheduler.outcomes(row, now), shownAt: shown?.card.id === id ? shown.shownAt : now };
        return;
      }
      shown = null;
    };
    await load();

    const stillDue = (s: Schedule, now: number) => s.state !== "review" && s.state !== "new" && s.due !== null && s.due < now + LEARN_AHEAD_MS;

    return {
      deckId,
      current: () => shown?.card ?? null,
      cardsLeft: () => queue.length,
      intervals() {
        if (!shown) return null;
        const at = clock.now();
        const gap = (r: Rating) => shown!.outcomes[r].due! - at;
        return { again: gap("again"), hard: gap("hard"), good: gap("good"), easy: gap("easy") };
      },
      summary: () => ({ cards: done.length, ms: done.reduce((sum, d) => sum + d.ms, 0) }),
      canUndo: () => done.length > 0,

      rate: (rating) =>
        serial(async () => {
          if (!shown) throw new Error("There is no card to rate.");
          const { card, schedule, shownAt } = shown;
          const now = clock.now();
          const after = scheduler.outcomes(schedule, now)[rating];
          const ms = Math.min(Math.max(0, now - shownAt), MAX_ANSWER_MS);
          await store.batch([
            updateSchedule(card.id, after),
            {
              sql: "INSERT INTO review (card_id, reviewed_at, rating, kind, duration_ms, before) VALUES (?, ?, ?, ?, ?, ?)",
              params: [card.id, now, RATINGS.indexOf(rating) + 1, KIND[schedule.state], ms, JSON.stringify(schedule)],
            },
          ]);
          const [log] = await store.all<{ id: number }>("SELECT MAX(id) AS id FROM review WHERE card_id = ?", [card.id]);
          done.push({ reviewId: log.id, cardId: card.id, rating, before: schedule, ms });
          queue.shift();
          if (stillDue(after, now)) queue.push(card.id);
          await load();
        }),

      undo: () =>
        serial(async () => {
          const last = done.pop();
          if (!last) return null;
          await store.batch([updateSchedule(last.cardId, last.before), { sql: "DELETE FROM review WHERE id = ?", params: [last.reviewId] }]);
          queue.splice(0, queue.length, last.cardId, ...queue.filter((id) => id !== last.cardId));
          await load();
          return { rating: last.rating, card: shown!.card };
        }),

      skip: () =>
        serial(async () => {
          queue.shift();
          await load();
        }),

      refresh: () => serial(load),
    };
  }

  const live = async (deckId: number) => {
    const [deck] = await store.all<{ new_per_day: number }>("SELECT new_per_day FROM live_deck WHERE id = ?", [deckId]);
    if (!deck) throw new Error(NO_DECK);
    return deck;
  };

  /** New cards of a deck that are not paused, in the order they were made (imports: Anki's order). */
  const newCards = (deckId: number, limit: number) =>
    ids("SELECT id FROM card WHERE deck_id = ? AND suspended = 0 AND state = 'new' ORDER BY position IS NULL, position, id LIMIT ?", [deckId, limit]);

  return {
    async startRun(deckId: number) {
      const deck = await live(deckId);
      const now = clock.now();
      const due = dueCondition(now);
      const [{ n }] = await store.all<{ n: number }>(`SELECT ${introducedToday("?")} AS n`, [deckId, dayStart(now)]);
      const where = `card.deck_id = ? AND ${due.sql}`;
      const learning = await ids(`SELECT id FROM card WHERE ${where} AND card.state IN ('learning', 'relearning') ORDER BY due, id`, [deckId, ...due.params]);
      const reviews = await ids(`SELECT id FROM card WHERE ${where} AND card.state = 'review' ORDER BY due, id`, [deckId, ...due.params]);
      const fresh = await newCards(deckId, Math.max(0, deck.new_per_day - n));
      return makeRun(deckId, [...learning, ...reviews, ...fresh]);
    },

    /** A run of the next `count` new cards, past today's limit. */
    async studyMore(deckId: number, count: number) {
      await live(deckId);
      return makeRun(deckId, await newCards(deckId, Math.max(0, count)));
    },
  };
}
