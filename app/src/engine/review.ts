import { canShow } from "./card-kind";
import type { Card, Clock } from "./engine";
import { daysAhead, dayStart, nextDayStart } from "./day";
import { settleShows } from "./shows";
import { knownSchedule, RATINGS, type Rating, type Schedule, type Scheduler } from "./schedule";
import type { Aim } from "./settings";
import { subtree } from "./tree-sql";
import type { SqlValue, Statement, Store } from "./store";

/** Cards in (re)learning that fall due this soon show now, when no other card is waiting. */
const LEARN_AHEAD_MS = 20 * 60_000;
/** What a person can say of a card in a run: a rating, or that they know it already. */
export type Said = Rating | "known";

/** Time spent on one card counts for at most this long. A card left open is not a long review. */
const MAX_ANSWER_MS = 60_000;
const DAY = 86_400_000;

/**
 * A review run of one deck: the cards that are due, and the new cards that are left for today.
 * The order is Anki's: a learning card that is due, then the other cards, then a learning card that is due soon.
 */
export interface Run {
  deckId: number;
  /** The run holds cards that the person picked (`studyThese`). */
  picked: boolean;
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
   * When the card changed since it was shown (an import or a restore), nothing is saved and the run reads it again.
   */
  rate(rating: Rating): Promise<void>;
  /**
   * The person knows this card already: it leaves the run and comes back after `KNOWN_DAYS` (ADR 0019). It is no
   * rating: `summary` does not count it. For a new card, the next new card of its deck comes into the run. Else as `rate`.
   */
  know(): Promise<void>;
  /**
   * Take back the last rating or `know`, back to the start of the run. null when there is none.
   * `card` is null when that card or its review was removed since: there is nothing to restore.
   * A schedule that changed since the rating (an update import) stays; only the review goes.
   * A write that fails keeps the Undo.
   */
  undo(): Promise<{ rating: Said; card: Card | null } | null>;
  /** Leave the current card for later: no rating, no change. It is not shown again in this run. */
  skip(): Promise<void>;
  /** Read the current card again, after an edit. A card that is gone or paused is dropped. */
  refresh(): Promise<void>;
  /** The cards that `refresh` or a load dropped, and that are back now (Undo of a delete or a pause), are to review again, the first of them now. */
  putBack(): Promise<void>;
}

/** Ratings between two cards of one note, when the run has enough other cards. */
const APART = 5;

const NO_DECK = "There is no deck with that id.";
export const SCHEDULE_COLUMNS = "state, due, stability, difficulty, reps, lapses, step, last_review, modified_at";

/** The cards that are due now: reviews due before the day ends, learning cards due within the look-ahead. Never a paused card, never a card banki cannot show. */
const dueCondition = (now: number): { sql: string; params: SqlValue[] } => ({
  sql: `card.suspended = 0 AND card.shows = 1 AND ((card.state = 'review' AND card.due < ?) OR (card.state IN ('learning', 'relearning') AND card.due < ?))`,
  params: [nextDayStart(now), now + LEARN_AHEAD_MS],
});

/**
 * The reviews due tomorrow, to study ahead (ADR 0008). Not a card rated today: it was just seen. Not a card with
 * nothing to count the days from: FSRS would take it for a new card and give it back in minutes.
 */
const aheadCondition = (now: number): { sql: string; params: SqlValue[] } => {
  const tomorrow = nextDayStart(now);
  return {
    sql: `card.suspended = 0 AND card.shows = 1 AND card.state = 'review' AND card.due >= ? AND card.due < ? AND (card.last_review < ? OR (card.last_review IS NULL AND card.stability IS NOT NULL))`,
    params: [tomorrow, nextDayStart(tomorrow), dayStart(now)],
  };
};

/**
 * The card is not one that a normal run would hold now. A review card waits for a later day, a learning card for
 * more than the look-ahead.
 */
const notDue = (s: Schedule, now: number) => s.state !== "new" && s.due !== null && s.due >= (s.state === "review" ? nextDayStart(now) : now + LEARN_AHEAD_MS);

/**
 * A rating of a card that is not due, and was rated today or has nothing to count the days from, adds only a
 * history row (ADR 0011). Again is a lapse whenever it comes.
 */
const isPractice = (s: Schedule, rating: Rating, now: number) =>
  rating !== "again" && notDue(s, now) && (s.last_review === null ? s.stability === null : s.last_review >= dayStart(now));

/**
 * The first review of a new card is the day it was introduced. Undo deletes that row, so it gives the card back.
 * A card that was started again and seen once more that day counts once.
 * A card that the person knew already has no rating there, so it takes no place.
 * Only banki's own answers count (`before` is set): Anki answers from before an import do not use up today's limit.
 */
const introducedToday = (deck: string) =>
  `(SELECT COUNT(DISTINCT introduced.id) FROM review JOIN card introduced ON introduced.id = review.card_id
    WHERE introduced.deck_id = ${deck} AND review.rating > 0 AND review.reviewed_at >= ? AND json_extract(review.before, '$.state') = 'new')`;

/**
 * The place of a card in a mixed deck: a number that only its id gives, so the order is the same at every read and no
 * card is written (ADR 0017). The square keeps neighbours apart; every step stays inside SQLite's 64-bit integers.
 */
const MIXED_PLACE = "((card.id % 2147483647) * (card.id % 2147483647) % 2147483647 * 48271 + card.id * 2654435761) % 2147483647";

/** New cards in line: the order of the deck, then as added (imports: Anki's order). */
const NEW_LINE = `CASE WHEN (SELECT new_mixed FROM deck WHERE deck.id = card.deck_id) THEN ${MIXED_PLACE} END, card.position IS NULL, card.position, card.id`;

/** A card that a run of picked cards can take. */
const PICKABLE = "card.suspended = 0 AND card.shows = 1";

/** A new card that a run can take. */
const NEW_CARD = "card.state = 'new' AND card.suspended = 0 AND card.shows = 1";

/** The count columns for a deck row: `due_count`, `new_available` and `introduced`. Settle the flags first (`settleShows`). */
export const deckCounts = (now: number): { sql: string; params: SqlValue[] } => {
  const due = dueCondition(now);
  return {
    sql: `(SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id AND ${due.sql}) AS due_count,
          (SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id AND ${NEW_CARD}) AS new_available,
          ${introducedToday("deck.id")} AS introduced`,
    params: [...due.params, dayStart(now)],
  };
};

/** How many new cards the deck lets in today, as far as the cards go. */
export const newToday = (perDay: number, introduced: number, available: number) => Math.max(0, Math.min(perDay - introduced, available));

const KIND: Record<Schedule["state"], string> = { new: "learn", learning: "learn", review: "review", relearning: "relearn" };

/** A review before its day is Anki's "filtered" row (ADR 0008). */
const kindOf = (s: Schedule, rating: Rating, now: number) => {
  // Anki's "cram" row is an answer that does not count for the schedule.
  if (isPractice(s, rating, now)) return "cram";
  return s.state === "review" && s.due !== null && daysAhead(s.due, now) > 0 ? "filtered" : KIND[s.state];
};

/**
 * A card in the run. `guid` and `ord` say which card it is: after a restore the same id can hold another card.
 * `learnAt` places a learning card by its due time; it is null for every other card.
 */
type Entry = { id: number; guid: string; ord: number; learnAt: number | null };
type Shown = { entry: Entry; card: Card; schedule: Schedule; shownAt: number };
type Done = { entry: Entry; rating: Said; before: Schedule; after: Schedule; reviewId: number; reviewedAt: number; ms: number; /** The new card that came in for it (`know`). */ instead?: Entry };

const SCHEDULE_KEYS = SCHEDULE_COLUMNS.split(", ") as (keyof Schedule)[];
const SAME_CARD = "card.id = ? AND card.ord = ? AND card.note_id = (SELECT id FROM note WHERE guid = ?)";
const sameCard = (e: Entry): SqlValue[] => [e.id, e.ord, e.guid];

/** The card is still this card, with this schedule. An import or a restore changes that. */
const unchanged = (e: Entry, s: Schedule): { sql: string; params: SqlValue[] } => ({
  sql: `${SAME_CARD} AND ${SCHEDULE_KEYS.map((k) => `card.${k} IS ?`).join(" AND ")}`,
  params: [...sameCard(e), ...SCHEDULE_KEYS.map((k) => s[k])],
});

/** Writes the schedule `to`, only over the schedule `from`. */
const updateSchedule = (e: Entry, from: Schedule, to: Schedule): Statement => {
  const where = unchanged(e, from);
  return { sql: `UPDATE card SET ${SCHEDULE_KEYS.map((k) => `${k} = ?`).join(", ")} WHERE ${where.sql}`, params: [...SCHEDULE_KEYS.map((k) => to[k]), ...where.params] };
};

/** The row one rating wrote. The id alone is not enough after a restore. */
const RATING_ROW = "id = ? AND card_id = ? AND reviewed_at = ? AND before = ?";
const ratingRow = (d: Done): SqlValue[] => [d.reviewId, d.entry.id, d.reviewedAt, JSON.stringify(d.before)];

/**
 * The schedule each rating gives. For a card that is not due, Hard, Good and Easy never make it due sooner
 * than it was, and practice leaves it as it is (ADR 0011). Sync gives answers again with this too.
 */
export function outcomesOf(scheduler: Scheduler, s: Schedule, now: number, aim: Aim): Record<Rating, Schedule> {
  const out = scheduler.outcomes(s, now, aim);
  if (notDue(s, now)) {
    for (const rating of RATINGS.slice(1)) out[rating] = isPractice(s, rating, now) ? s : { ...out[rating], due: Math.max(out[rating].due!, s.due!) };
  }
  return out;
}

const isLearning = (state: Schedule["state"]) => state === "learning" || state === "relearning";

export function createReviews({ store, clock, scheduler, aim, getCard }: { store: Store; clock: Clock; scheduler: Scheduler; /** The aim of the next rating (`settings.ts`). */ aim: () => Aim; getCard: (id: number) => Promise<Card | null> }) {
  /** The cards that `where` picks, as entries of a run. */
  const entries = async (where: string, params: SqlValue[]): Promise<Entry[]> => {
    const rows = await store.all<{ id: number; guid: string; ord: number; state: Schedule["state"]; due: number | null }>(
      `SELECT card.id, note.guid, card.ord, card.state, card.due FROM card JOIN note ON note.id = card.note_id WHERE ${where}`,
      params,
    );
    return rows.map((r) => ({ id: r.id, guid: r.guid, ord: r.ord, learnAt: isLearning(r.state) ? r.due : null }));
  };

  /**
   * The schedule each rating gives. For a card that is not due, Hard, Good and Easy never make it due sooner
   * than it was, and practice leaves it as it is (ADR 0011).
   */
  const outcomes = (s: Schedule, now: number) => outcomesOf(scheduler, s, now, aim());

  /**
   * `ahead`: the run also reviews cards that are due tomorrow. `picked`: it reviews cards that the person
   * chose, due or not.
   */
  async function makeRun(deckId: number, queue: Entry[], { ahead = false, picked = false } = {}): Promise<Run> {
    let shown: Shown | null = null;
    const done: Done[] = [];
    let skipped = 0;
    const dropped: Entry[] = [];
    /** Every card that was in the run, so that a card that was skipped or undone does not come in again. */
    const seen = new Set(queue.map((e) => e.id));
    // One write at a time. A call that comes while one runs does nothing: a double key press must not rate two cards.
    let working = false;
    // `refresh` only reads, so a write does not get lost behind it: the write waits for the read.
    let reading: Promise<unknown> = Promise.resolve();
    const exclusive = async <T>(work: () => Promise<T>, whenBusy: T): Promise<T> => {
      if (working) return whenBusy;
      working = true;
      try {
        await reading;
        return await work();
      } finally {
        working = false;
      }
    };

    const remove = (id: number) => queue.splice(0, queue.length, ...queue.filter((e) => e.id !== id));
    const learning = () => queue.filter((e) => e.learnAt !== null).sort((a, b) => a.learnAt! - b.learnAt!);

    /**
     * The next card that is not a learning card. One card of a note can give the answer to another, so a card whose
     * note was just rated waits: behind `APART` other notes when there are that many, else as far back as it can.
     */
    const next = () => {
      const others = queue.filter((e) => e.learnAt === null);
      for (let n = APART; n > 0; n--) {
        const recent = new Set(done.slice(-n).map((d) => d.entry.guid));
        const other = others.find((e) => !recent.has(e.guid));
        if (other) return other;
      }
      return others[0];
    };

    /** A learning card that is due, else the next other card, else the learning card that is due soonest. */
    const pick = (now: number) => {
      const [first] = learning();
      return first && first.learnAt! <= now ? first : (next() ?? first);
    };

    /** Show `keep`, or else the card whose turn it is. A card that is gone from the store, or paused since the run began, is dropped. */
    const load = async (keep = shown && queue.includes(shown.entry) ? shown.entry : null) => {
      while (queue.length > 0) {
        const now = clock.now();
        const entry = keep && queue.includes(keep) ? keep : pick(now);
        const card = await getCard(entry.id);
        const [row] = card ? await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE ${SAME_CARD}`, sameCard(entry)) : [];
        if (!card || !row || card.paused) {
          dropped.push(...queue.splice(queue.indexOf(entry), 1));
          continue;
        }
        shown = { entry, card, schedule: row, shownAt: shown?.entry === entry ? shown.shownAt : now };
        return;
      }
      shown = null;
    };
    await load();

    const rated = () => done.filter((d) => d.rating !== "known");
    const stillDue = (s: Schedule, now: number) => isLearning(s.state) && s.due !== null && s.due < now + LEARN_AHEAD_MS;

    /** The card changed under the run. It stays, at its new place, only when it is still to review. */
    const readAgain = async (entry: Entry) => {
      remove(entry.id);
      const due = dueCondition(clock.now());
      const early = picked ? { sql: PICKABLE, params: [] } : ahead ? aheadCondition(clock.now()) : { sql: "0", params: [] };
      await settleShows(store);
      queue.unshift(...(await entries(`${SAME_CARD} AND (${NEW_CARD} OR (${due.sql}) OR (${early.sql}))`, [...sameCard(entry), ...due.params, ...early.params])));
      await load(null);
    };

    const say = (rating: Said): Promise<void> => {
      const asked = shown;
      return exclusive(async () => {
        // The card that was on screen at the press is gone: a read took it away.
        if (asked && shown?.entry !== asked.entry) return;
        if (!shown) throw new Error("There is no card to rate.");
        const { entry, card, schedule, shownAt } = shown;
        if (!canShow(card)) throw new Error("banki cannot show this kind of card yet.");
        const now = clock.now();
        const after = rating === "known" ? knownSchedule(schedule, now) : outcomes(schedule, now)[rating];
        const ms = rating === "known" ? 0 : Math.min(Math.max(0, now - shownAt), MAX_ANSWER_MS);
        const before = JSON.stringify(schedule);
        // One transaction. No row is written when the card is not the one that was shown.
        await store.batch([
          updateSchedule(entry, schedule, after),
          {
            sql: "INSERT INTO review (card_id, reviewed_at, rating, kind, duration_ms, before) SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0",
            params: [card.id, now, rating === "known" ? 0 : RATINGS.indexOf(rating) + 1, rating === "known" ? "known" : kindOf(schedule, rating, now), ms, before],
          },
        ]);
        const saved = unchanged(entry, after);
        const [{ id }] = await store.all<{ id: number | null }>(
          `SELECT MAX(id) AS id FROM review WHERE card_id = ? AND reviewed_at = ? AND before = ? AND EXISTS (SELECT 1 FROM card WHERE ${saved.sql})`,
          [card.id, now, before, ...saved.params],
        );
        if (id === null) return readAgain(entry);
        // A new card that is known takes no place of today's, so the next one takes its place. Not in a run of chosen cards.
        const [instead] = rating === "known" && schedule.state === "new" && !picked && !ahead ? await newCards(card.deckId, 1, [...seen]) : [];
        done.push({ entry, rating, before: schedule, after, reviewId: id, reviewedAt: now, ms, instead });
        remove(card.id);
        if (instead) {
          seen.add(instead.id);
          queue.push(instead);
        }
        if (stillDue(after, now)) {
          let learnAt = after.due!;
          // As Anki: with only learning cards left, the card just rated waits behind the next one, not to show twice in a row.
          const [next] = learning();
          if (queue.every((e) => e.learnAt !== null) && next && next.learnAt! >= learnAt && next.learnAt! + 1000 < now + LEARN_AHEAD_MS) learnAt = next.learnAt! + 1000;
          queue.push({ ...entry, learnAt });
        }
        await load(null);
      }, undefined);
    };

    return {
      deckId,
      picked,
      current: () => shown?.card ?? null,
      cardsLeft: () => queue.length,
      intervals() {
        if (!shown || !canShow(shown.card)) return null;
        // Worked out at the clock time of the call, the way `rate` does it, so a label is what gets saved.
        const now = clock.now();
        const out = outcomes(shown.schedule, now);
        // A review is due on a day, so its label counts days. A clock change makes a day 23 or 25 hours long.
        const gap = (r: Rating) => (out[r].state === "review" ? daysAhead(out[r].due!, now) * DAY : out[r].due! - now);
        return { again: gap("again"), hard: gap("hard"), good: gap("good"), easy: gap("easy") };
      },
      summary: () => ({ cards: new Set(rated().map((d) => d.entry.id)).size, answers: rated().length, ms: done.reduce((sum, d) => sum + d.ms, 0), skipped }),
      canUndo: () => done.length > 0,

      rate: say,
      know: () => say("known"),

      undo: () =>
        exclusive(async () => {
          const last = done.at(-1);
          if (!last) return null;
          const { entry } = last;
          // The card or the rating may be gone: deleted, or replaced by a restore. Then there is nothing to put back.
          const [there] = (await getCard(entry.id))
            ? await store.all(`SELECT 1 FROM review WHERE ${RATING_ROW} AND EXISTS (SELECT 1 FROM card WHERE ${SAME_CARD})`, [...ratingRow(last), ...sameCard(entry)])
            : [];
          if (there) {
            await store.batch([
              updateSchedule(entry, last.after, last.before),
              { sql: `DELETE FROM review WHERE ${RATING_ROW} AND EXISTS (SELECT 1 FROM card WHERE ${SAME_CARD})`, params: [...ratingRow(last), ...sameCard(entry)] },
            ]);
          }
          // Only now: a write that failed keeps the Undo.
          done.pop();
          remove(entry.id);
          // The card is back in its place, so the one that came in for it goes, unless it was answered too.
          if (last.instead && queue.includes(last.instead)) {
            remove(last.instead.id);
            seen.delete(last.instead.id);
          }
          if (there) {
            // After an update import the schedule is not `before`, so the card's place comes from the store.
            const [current] = await entries(SAME_CARD, sameCard(entry));
            const restored = unchanged(entry, last.before);
            const [kept] = await store.all(`SELECT 1 FROM card WHERE ${restored.sql}`, restored.params);
            const back = kept ? entry : current;
            queue.unshift(back);
            await load(back);
          } else await load();
          return { rating: last.rating, card: there ? await getCard(entry.id) : null };
        }, null),

      skip: () =>
        exclusive(async () => {
          if (shown) queue.splice(queue.indexOf(shown.entry), 1);
          skipped++;
          await load();
        }, undefined),

      refresh() {
        if (working) return Promise.resolve();
        const read = reading.then(() => load());
        reading = read.catch(() => {});
        return read;
      },

      putBack: () =>
        exclusive(async () => {
          const back: Entry[] = [];
          for (const entry of dropped.splice(0)) {
            // Undo of a rating can bring a dropped card into the queue, and a load then drops it a second time.
            if ([...queue, ...back].some((e) => e.id === entry.id)) continue;
            const [there] = await store.all(`SELECT 1 FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${SAME_CARD} AND card.suspended = 0`, sameCard(entry));
            (there ? back : dropped).push(entry);
          }
          if (back.length === 0) return;
          queue.unshift(...back);
          await load(back[0]);
        }, undefined),
    };
  }

  /** The deck and its sub-decks, all the way down, parents first. Throws when the deck is not there. */
  const tree = async (deckId: number) => {
    await settleShows(store);
    const decks = await store.all<{ id: number; new_per_day: number }>(
      `WITH RECURSIVE ${subtree()}
       SELECT deck.id, deck.new_per_day FROM live_deck deck JOIN tree ON tree.id = deck.id ORDER BY deck.id`,
      [deckId],
    );
    if (decks.length === 0) throw new Error(NO_DECK);
    return decks;
  };

  /** New cards of a deck that are not paused and that banki can show, in the deck's order. */
  const newCards = (deckId: number, limit: number, /** Ids to leave out. */ except: number[] = []) =>
    entries(`card.deck_id = ? AND ${NEW_CARD} AND card.id NOT IN (SELECT value FROM json_each(?)) ORDER BY ${NEW_LINE} LIMIT ?`, [deckId, JSON.stringify(except), limit]);

  /** What a normal run of a deck holds now. */
  const todays = async (deckId: number): Promise<Entry[]> => {
    const decks = await tree(deckId);
    const now = clock.now();
    const due = dueCondition(now);
    const where = `card.deck_id IN (${decks.map(() => "?").join(", ")}) AND ${due.sql}`;
    const params = [...decks.map((d) => d.id), ...due.params];
    const cards = await entries(`${where} ORDER BY card.due, card.id`, params);
    const fresh: Entry[] = [];
    for (const deck of decks) {
      const [{ n }] = await store.all<{ n: number }>(`SELECT ${introducedToday("?")} AS n`, [deck.id, dayStart(now)]);
      fresh.push(...(await newCards(deck.id, Math.max(0, deck.new_per_day - n))));
    }
    return [...cards, ...fresh];
  };

  /** The cards to study ahead. None while the deck still has cards for today. */
  const aheadCards = async (deckId: number): Promise<Entry[]> => {
    if ((await todays(deckId)).length > 0) return [];
    const decks = await tree(deckId);
    const early = aheadCondition(clock.now());
    return entries(`card.deck_id IN (${decks.map(() => "?").join(", ")}) AND ${early.sql} ORDER BY card.due, card.id`, [...decks.map((d) => d.id), ...early.params]);
  };

  return {
    /** Studying a deck studies its sub-decks too. Each deck lets in its own number of new cards. */
    startRun: async (deckId: number) => makeRun(deckId, await todays(deckId)),
    studyAhead: async (deckId: number) => makeRun(deckId, await aheadCards(deckId), { ahead: true }),
    countAhead: async (deckId: number) => (await aheadCards(deckId)).length,

    /** A run of these cards of a deck, whatever is due and whatever today's limit is: due ones first, then new ones in line. */
    async studyThese(deckId: number, ids: number[]) {
      await tree(deckId);
      const queue = await entries(`card.id IN (SELECT value FROM json_each(?)) AND ${PICKABLE} ORDER BY card.state = 'new', card.due, ${NEW_LINE}`, [JSON.stringify(ids)]);
      return makeRun(deckId, queue, { picked: true });
    },
    async countThese(ids: number[]) {
      await settleShows(store);
      const [{ n }] = await store.all<{ n: number }>(`SELECT COUNT(*) AS n FROM card WHERE card.id IN (SELECT value FROM json_each(?)) AND ${PICKABLE}`, [JSON.stringify(ids)]);
      return n;
    },

    /** A run of the next `count` new cards of the deck and its sub-decks, past today's limit. */
    async studyMore(deckId: number, count: number) {
      const queue: Entry[] = [];
      for (const deck of await tree(deckId)) queue.push(...(await newCards(deck.id, Math.max(0, count) - queue.length)));
      return makeRun(deckId, queue);
    },
  };
}
