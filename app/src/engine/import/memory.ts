import { DefaultScheduler, type Grade } from "ts-fsrs";
import { Reschedule } from "ts-fsrs/reschedule";
import type { ReadReview } from "../apkg/types";
import { answersOf } from "./answers";

export type Memory = { stability: number; difficulty: number };

/**
 * Builds a card's memory from its review log with ts-fsrs, pinned to FSRS-6 (Anki's model; ts-fsrs 6
 * defaults to FSRS-7). Default weights. Gives null when the log holds no answer.
 */
export async function replayMemory(): Promise<(log: ReadReview[]) => Memory | null> {
  const reschedule = new Reschedule(await DefaultScheduler({ version: "FSRS-6" }));
  return (log) => {
    const history = answersOf(log).map((r) => ({ rating: r.rating as Grade, reviewTime: new Date(r.id) }));
    if (history.length === 0) return null;
    const { stability, difficulty } = reschedule.replay({ history }).memoryState;
    return { stability, difficulty };
  };
}
