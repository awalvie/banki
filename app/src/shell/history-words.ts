import type { HistoryEntry, NextStep } from "../engine";
import { RATING_LABEL } from "./format";

// The words of card history and of Start this card again that the web and the phone app share.

/** The newest entries that show before "Show all". */
export const FIRST = 5;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const stepText = (next: NextStep) => {
  if ("days" in next) return plural(next.days, "day");
  const minutes = Math.max(1, Math.round(next.minutes));
  return minutes < 60 ? `${minutes} min` : plural(Math.round(minutes / 60), "hour");
};

export const entryText = (entry: HistoryEntry) => {
  if (entry.what === "restarted") return "Started again";
  if (entry.what === "known") return "Known already";
  if (entry.what === "byHand") return "Due date set by hand";
  return `${RATING_LABEL[entry.rating]}${entry.next ? `, next in ${stepText(entry.next)}` : ""}`;
};

/** `18 Dec`, with the year when it is not this one. */
export const dayText = (at: number, now: number) => {
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear();
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }) });
};

/** The toast after Start this card again. */
export const startedText = (count: number) => (count > 0 ? "Card starts again." : "That card is new already.");
