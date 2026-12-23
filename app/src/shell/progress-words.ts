import { LONG_DAYS, MIN_REVIEWS, type Progress } from "../engine";
import { cardCount, formatCount } from "./format";

/** `Tue 23 Dec`. */
export const dayName = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/** `0 min`, `under 1 min`, `6 min`, `1 h`, `1 h 20 min`. */
export function timeText(ms: number): string {
  if (ms <= 0) return "0 min";
  if (ms < 60_000) return "under 1 min";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 === 0 ? `${formatCount(minutes / 60)} h` : `${formatCount(Math.floor(minutes / 60))} h ${minutes % 60} min`;
}

/** The share that was not Again, in whole percent. null with too few reviews to say. 100% and 0% only when it is true. */
export function recallPercent({ reviews, passed }: Progress["recall"]): number | null {
  if (reviews < MIN_REVIEWS) return null;
  const percent = Math.round((passed / reviews) * 100);
  if (percent === 100 && passed < reviews) return 99;
  return percent === 0 && passed > 0 ? 1 : percent;
}

export const reviewCount = (n: number) => `${formatCount(n)} ${n === 1 ? "review" : "reviews"}`;

export const STAGE_LABEL: Record<keyof Progress["stages"], string> = {
  new: "New", learning: "Learning", short: `Known, under ${LONG_DAYS} days`, long: `Known, ${LONG_DAYS} days or more`, paused: "Paused",
};

/** Under the number of "How well you remember". */
export const recallLine = (reviews: number) => `remembered, in ${reviewCount(reviews)} of known cards in the last 30 days.`;
export const tooFewLine = (reviews: number) => `Not enough reviews yet: ${formatCount(reviews)} of the ${MIN_REVIEWS} needed, in the last 30 days.`;
export const NOTHING_COMING = "Nothing due in the next 30 days.";
export const COMING_NOTE = "Today includes overdue cards. New cards are not counted.";
export const NOTHING_DONE = "No reviews in the last 30 days.";
export const studyTimeLine = (ms: number) => {
  const line = `${timeText(ms)} of study in the last 30 days.`;
  // "under 1 min" starts a sentence here, and only here.
  return line[0]!.toUpperCase() + line.slice(1);
};

export const comingLine = (total: number) => `${cardCount(total)} due in the next 30 days.`;
