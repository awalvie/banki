import { canShow } from "./card-kind";
import type { Card, Clock } from "./engine";
import { daysAhead, dayStart, nextDayStart } from "./day";
import { RATINGS, type Rating, type Schedule, type Scheduler } from "./schedule";
import { subtree } from "./tree-sql";
import type { SqlValue, Statement, Store } from "./store";

/** Cards in (re)learning that fall due this soon show now, when no other card is waiting. */
const LEARN_AHEAD_MS = 20 * 60_000;
/** Time spent on one card counts for at most this long. A card left open is not a long review. */
const MAX_ANSWER_MS = 60_000;
const DAY = 86_400_000;

/** A review run of one deck: the cards that are due, and the new cards that are left for today. */
export interface Run {
  deckId: number;
  /** The card to review now. null when the run is over. */
  current(): Card | null;
  /** Cards still to review, the current one too. */
  cardsLeft(): number;
  /**
   * Time from now to the next review, in ms, for each rating: minutes for a learning step, else whole study days.
   * null when the run is over.
   */
  intervals(): Record<Rating, number> | null;
  /**
   * What the run did so far. `cards` counts each card once, `answers` every rating (a card that came back counts twice),
   * `ms` is the sum of the answer times, each capped at 60 s. Undo takes a rating off these three. `skipped` counts the Skips.
   */
  summary(): { cards: number; answers: number; ms: number; skipped: number };
  canUndo(): boolean;
  /**
   * Save a rating at once. A card that is still due soon comes back later in the run.
   * A call while another write is running does nothing, so a held key cannot rate two cards.
   * A card banki cannot show (see `canShow`) is never rated.
   */
  rate(rating: Rating): Promise<void>;
  /**
   * Take back the last rating, back to the start of the run. null when there is none.
   * `card` is null when that card was deleted since: there is nothing to restore.
   */
  undo(): Promise<{ rating: Rating; card: Card | null } | null>;
  /** Leave the current card for later: no rating, no change. It is not shown again in this run. */
  skip(): Promise<void>;
  /** Read the current card again, after an edit. A card that is gone or paused is dropped. */
  refresh(): Promise<void>;
}

const NO_DECK = "There is no deck with that id.";
export const SCHEDULE_COLUMNS = "state, due, stability, difficulty, reps, lapses, step, last_review, modified_at";

/** The cards that are due now: reviews due before the day ends, learning cards due within the look-ahead. Never a paused card. */
const dueCondition = (now: number): { sql: string; params: SqlValue[] } => ({
  sql: `card.suspended = 0 AND ((card.state = 'review' AND card.due < ?) OR (card.state IN ('learning', 'relearning') AND card.due < ?))`,
  params: [nextDayStart(now), now + LEARN_AHEAD_MS],
});

/**
 * The first review of a new card is the day it was introduced. Undo deletes that row, so it gives the card back.
 * Only banki's own answers count (`before` is set): Anki answers from before an import do not use up today's limit.
 */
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

type Shown = { card: Card; schedule: Schedule; shownAt: number };
type Done = { cardId: number; rating: Rating; before: Schedule; ms: number };

export function createReviews({ store, clock, scheduler, getCard }: { store: Store; clock: Clock; scheduler: Scheduler; getCard: (id: number) => Promise<Card | null> }) {
  const ids = async (sql: string, params: SqlValue[]) => (await store.all<{ id: number }>(sql, params)).map((r) => r.id);

  async function makeRun(deckId: number, queue: number[]): Promise<Run> {
    let shown: Shown | null = null;
    const done: Done[] = [];
    let skipped = 0;
    // One write at a time. A call that comes while one runs does nothing: a double key press must not rate two cards.
    let working = false;
    const exclusive = async <T>(work: () => Promise<T>, whenBusy: T): Promise<T> => {
      if (working) return whenBusy;
      working = true;
      try {
        return await work();
      } finally {
        working = false;
      }
    };

    /** Show the first card in the queue. A card that is gone from the store, or paused, is dropped. */
    const load = async () => {
      while (queue.length > 0) {
        const id = queue[0];
        const card = await getCard(id);
        const [row] = card ? await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]) : [];
        // A card paused since the run began leaves it.
        if (!card || !row || card.paused) {
          queue.shift();
          continue;
        }
        const now = clock.now();
        shown = { card, schedule: row, shownAt: shown?.card.id === id ? shown.shownAt : now };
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
        if (!shown || !canShow(shown.card)) return null;
        // Worked out at the clock time of the call, the way `rate` does it, so a label is what gets saved.
        const now = clock.now();
        const out = scheduler.outcomes(shown.schedule, now);
        // A review is due on a day, so its label counts days. A clock change makes a day 23 or 25 hours long.
        const gap = (r: Rating) => (out[r].state === "review" ? daysAhead(out[r].due!, now) * DAY : out[r].due! - now);
        return { again: gap("again"), hard: gap("hard"), good: gap("good"), easy: gap("easy") };
      },
      summary: () => ({ cards: new Set(done.map((d) => d.cardId)).size, answers: done.length, ms: done.reduce((sum, d) => sum + d.ms, 0), skipped }),
      canUndo: () => done.length > 0,

      rate: (rating) =>
        exclusive(async () => {
          if (!shown) throw new Error("There is no card to rate.");
          const { card, schedule, shownAt } = shown;
          if (!canShow(card)) throw new Error("banki cannot show this kind of card yet.");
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
          done.push({ cardId: card.id, rating, before: schedule, ms });
          queue.shift();
          if (stillDue(after, now)) queue.push(card.id);
          await load();
        }, undefined),

      undo: () =>
        exclusive(async () => {
          const last = done.pop();
          if (!last) return null;
          queue.splice(0, queue.length, ...queue.filter((id) => id !== last.cardId));
          // The card may be gone, deleted since the rating. Then there is nothing to put back.
          const card = await getCard(last.cardId);
          if (card) {
            // Anki rows come before banki's, so this card's newest review is the rating being taken back.
            await store.batch([
              updateSchedule(last.cardId, last.before),
              { sql: "DELETE FROM review WHERE id = (SELECT MAX(id) FROM review WHERE card_id = ?)", params: [last.cardId] },
            ]);
            queue.unshift(last.cardId);
          }
          await load();
          return { rating: last.rating, card: card ? await getCard(last.cardId) : null };
        }, null),

      skip: () =>
        exclusive(async () => {
          queue.shift();
          skipped++;
          await load();
        }, undefined),

      refresh: () => exclusive(load, undefined),
    };
  }

  /** The deck and its sub-decks, all the way down, parents first. Throws when the deck is not there. */
  const tree = async (deckId: number) => {
    const decks = await store.all<{ id: number; new_per_day: number }>(
      `WITH RECURSIVE ${subtree()}
       SELECT deck.id, deck.new_per_day FROM live_deck deck JOIN tree ON tree.id = deck.id ORDER BY deck.id`,
      [deckId],
    );
    if (decks.length === 0) throw new Error(NO_DECK);
    return decks;
  };

  /** New cards of a deck that are not paused, in the order they were made (imports: Anki's order). */
  const newCards = (deckId: number, limit: number) =>
    ids("SELECT id FROM card WHERE deck_id = ? AND suspended = 0 AND state = 'new' ORDER BY position IS NULL, position, id LIMIT ?", [deckId, limit]);

  return {
    /** Studying a deck studies its sub-decks too. Each deck lets in its own number of new cards. */
    async startRun(deckId: number) {
      const decks = await tree(deckId);
      const now = clock.now();
      const due = dueCondition(now);
      const where = `card.deck_id IN (${decks.map(() => "?").join(", ")}) AND ${due.sql}`;
      const params = [...decks.map((d) => d.id), ...due.params];
      const learning = await ids(`SELECT id FROM card WHERE ${where} AND card.state IN ('learning', 'relearning') ORDER BY due, id`, params);
      const reviews = await ids(`SELECT id FROM card WHERE ${where} AND card.state = 'review' ORDER BY due, id`, params);
      const fresh: number[] = [];
      for (const deck of decks) {
        const [{ n }] = await store.all<{ n: number }>(`SELECT ${introducedToday("?")} AS n`, [deck.id, dayStart(now)]);
        fresh.push(...(await newCards(deck.id, Math.max(0, deck.new_per_day - n))));
      }
      return makeRun(deckId, [...learning, ...reviews, ...fresh]);
    },

    /** A run of the next `count` new cards of the deck and its sub-decks, past today's limit. */
    async studyMore(deckId: number, count: number) {
      const queue: number[] = [];
      for (const deck of await tree(deckId)) queue.push(...(await newCards(deck.id, Math.max(0, count) - queue.length)));
      return makeRun(deckId, queue);
    },
  };
}
