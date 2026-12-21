import { DefaultScheduler, type Grade } from "ts-fsrs";
import { Reschedule } from "ts-fsrs/reschedule";
import type { ReadReview } from "../apkg/types";
import { toStudyTime } from "../day";
import type { Memory } from "../schedule";
import { answersOf } from "./answers";

/**
 * Builds a card's memory from its review log with ts-fsrs, pinned to FSRS-6 (Anki's model; ts-fsrs 6
 * defaults to FSRS-7). Default weights. Gives null when the log holds no answer.
 */
export async function replayMemory(): Promise<(log: ReadReview[]) => Memory | null> {
  const reschedule = new Reschedule(await DefaultScheduler({ version: "FSRS-6" }));
  return (log) => {
    // ts-fsrs counts UTC days, so it gets study times. They never go back, so the order of the answers stays.
    let last = -Infinity;
    const history = answersOf(log).map((r) => ({ rating: r.rating as Grade, reviewTime: new Date((last = Math.max(last, toStudyTime(r.id)))) }));
    if (history.length === 0) return null;
    const { stability, difficulty } = reschedule.replay({ history }).memoryState;
    return { stability, difficulty };
  };
}
