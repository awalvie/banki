import { DefaultScheduler, Rating as Fsrs, State, type Grade } from "ts-fsrs";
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
const DAY = 86_400_000;

/** The FSRS scheduler. Pinned to FSRS-6, which Anki uses, with the default weights and retention. */
export async function createScheduler() {
  const fsrs = await DefaultScheduler({ version: "FSRS-6" });

  const toCard = (s: Schedule, now: number) => {
    // A card with a state but no memory yet (an import with no history) is scheduled like a new card.
    const known = s.state !== "new" && s.stability !== null && s.difficulty !== null;
    if (!known) return { ...fsrs.newCard({ now: new Date(now) }), reps: s.reps, lapses: s.lapses };
    return {
      cardId: "card",
      state: STATE_OF[s.state],
      scheduleStatus: STATUS_OF[s.state],
      stability: s.stability!,
      difficulty: s.difficulty!,
      dueAt: new Date(s.due ?? now),
      lastReviewAt: s.last_review === null ? null : new Date(s.last_review),
      reps: s.reps,
      lapses: s.lapses,
      scheduledDays: s.last_review !== null && s.due !== null ? Math.max(0, Math.round((s.due - s.last_review) / DAY)) : 0,
      learningStep: s.step,
    };
  };

  return {
    /** The schedule each rating would give, if the card is rated at `now`. */
    outcomes(s: Schedule, now: number): Record<Rating, Schedule> {
      const out = {} as Record<Rating, Schedule>;
      for (const rating of RATINGS) {
        const { card } = fsrs.review({ card: toCard(s, now), grade: GRADE[rating], now: new Date(now) });
        out[rating] = {
          state: NAME_OF[card.state],
          due: card.dueAt.getTime(),
          stability: card.stability,
          difficulty: card.difficulty,
          reps: card.reps,
          lapses: card.lapses,
          step: card.learningStep,
          last_review: card.lastReviewAt?.getTime() ?? now,
          modified_at: now,
        };
      }
      return out;
    },
  };
}

export type Scheduler = Awaited<ReturnType<typeof createScheduler>>;
