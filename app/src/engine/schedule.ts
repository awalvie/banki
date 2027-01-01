import { DefaultScheduler, Rating as Fsrs, State, type Grade } from "ts-fsrs";
import { dayStartAfter, daysAhead, fromStudyTime, toStudyTime } from "./day";
import { AIMS, DEFAULT_SETTINGS, type Aim } from "./settings";
import type { CardState } from "./engine";

export type Rating = "again" | "hard" | "good" | "easy";

/** A card's schedule, as the card table keeps it. All times are UTC ms. */
export type Schedule = {
  state: CardState;
  due: number | null;
  stability: number | null;
  difficulty: number | null;
  reps: number;
  lapses: number;
  step: number;
  last_review: number | null;
  modified_at: number | null;
};

export const RATINGS: Rating[] = ["again", "hard", "good", "easy"];
const GRADE: Record<Rating, Grade> = { again: Fsrs.Again, hard: Fsrs.Hard, good: Fsrs.Good, easy: Fsrs.Easy };
const STATE_OF: Record<CardState, State> = { new: State.New, learning: State.Learning, review: State.Review, relearning: State.Relearning };
const NAME_OF: CardState[] = ["new", "learning", "review", "relearning"];
const STATUS_OF: Record<CardState, "new" | "learning" | "review"> = { new: "new", learning: "learning", review: "review", relearning: "learning" };

export type Memory = { stability: number; difficulty: number };

/** FSRS-6 weights 8, 9 and 10 (fsrs-rs 6.6.2 `DEFAULT_PARAMETERS`), the ones the formula below needs. */
const [W8, W9, W10] = [1.8722, 0.1666, 0.796];
/** Anki's default `historical_retention`, and its default start ease. */
const SM2_RETENTION = 0.9;
export const START_EASE = 2.5;

/**
 * The memory of a card with no review log and no FSRS data, from its interval and SM-2 ease, as Anki does it
 * (fsrs-rs 6.6.2 `memory_state_from_sm2`, see docs/research-apkg.md section 11). At retention 0.9 the stability is the interval.
 */
export function memoryFromInterval(days: number, ease: number): Memory {
  const stability = days;
  const difficulty = 11 - (ease - 1) / (Math.exp(W8) * stability ** -W9 * Math.expm1((1 - SM2_RETENTION) * W10));
  return { stability, difficulty: Math.min(10, Math.max(1, difficulty)) };
}

/** A card that the person knows already comes back after this many days, to check. About 6 months (ADR 0019). */
export const KNOWN_DAYS = 180;

/**
 * The schedule of a card that the person knows already, as Anki's "Set due date" gives it: a review card with that
 * interval. It never comes sooner, and never with a weaker memory, than it had.
 */
export function knownSchedule(s: Schedule, now: number): Schedule {
  const memory = memoryFromInterval(KNOWN_DAYS, START_EASE);
  const due = dayStartAfter(now, KNOWN_DAYS);
  return {
    ...s,
    state: "review",
    due: s.state === "review" && s.due !== null ? Math.max(s.due, due) : due,
    stability: Math.max(s.stability ?? 0, memory.stability),
    difficulty: s.difficulty ?? memory.difficulty,
    step: 0,
    last_review: now,
    modified_at: now,
  };
}

/**
 * The FSRS scheduler. Pinned to FSRS-6, which Anki uses, with the default weights.
 * The aim (FSRS: desired retention) changes only the dates that a rating gives, never a saved one.
 */
export async function createScheduler() {
  const make = (aim: Aim) => DefaultScheduler({ version: "FSRS-6", desiredRetention: aim / 100 });
  const byAim = new Map(await Promise.all(AIMS.map(async (aim) => [aim, await make(aim)] as const)));
  /** A new card has no aim: any of them makes it. */
  const fsrs = byAim.get(DEFAULT_SETTINGS.aim)!;

  /** A card that an older banki imported has no memory and no interval. The dates give the interval, or less. */
  const memoryOf = (s: Schedule): Memory | null => {
    if (s.stability !== null && s.difficulty !== null) return { stability: s.stability, difficulty: s.difficulty };
    const since = s.last_review ?? s.modified_at;
    if ((s.state !== "review" && s.state !== "relearning") || s.due === null || since === null) return null;
    const days = daysAhead(s.due, since);
    return days >= 1 ? memoryFromInterval(days, START_EASE) : null;
  };

  /** The card as ts-fsrs takes it, with every time on the study clock (see day.ts). */
  const toCard = (s: Schedule, now: number) => {
    const memory = s.state === "new" ? null : memoryOf(s);
    // A card with a state but no memory yet (an import with no history) is scheduled like a new card.
    if (!memory) return { ...fsrs.newCard({ now: new Date(toStudyTime(now)) }), reps: s.reps, lapses: s.lapses };
    return {
      cardId: "card",
      state: STATE_OF[s.state],
      scheduleStatus: STATUS_OF[s.state],
      ...memory,
      dueAt: new Date(toStudyTime(s.due ?? now)),
      // No known last review counts as no days passed, as in Anki. A clock that went back must not give less than that.
      lastReviewAt: new Date(toStudyTime(Math.min(s.last_review ?? now, now))),
      reps: s.reps,
      lapses: s.lapses,
      scheduledDays: s.last_review !== null && s.due !== null ? Math.max(0, daysAhead(s.due, s.last_review)) : 0,
      learningStep: s.step,
    };
  };

  return {
    /** The schedule each rating would give, if the card is rated at `now` and the aim is `aim`. */
    outcomes(s: Schedule, now: number, aim: Aim): Record<Rating, Schedule> {
      const out = {} as Record<Rating, Schedule>;
      const study = toStudyTime(now);
      for (const rating of RATINGS) {
        const { card } = byAim.get(aim)!.review({ card: toCard(s, now), grade: GRADE[rating], now: new Date(study) });
        out[rating] = {
          state: NAME_OF[card.state],
          // A review is some days ahead on the local clock. A learning step is that many real minutes.
          due: card.state === State.Review ? fromStudyTime(card.dueAt.getTime()) : now + (card.dueAt.getTime() - study),
          stability: card.stability,
          difficulty: card.difficulty,
          reps: card.reps,
          lapses: card.lapses,
          step: card.learningStep,
          last_review: now,
          modified_at: now,
        };
      }
      return out;
    },
  };
}

export type Scheduler = Awaited<ReturnType<typeof createScheduler>>;
