import { daysAhead, type Card, type Rating } from "../engine";

/** When a card is next reviewed: as data, so the text is made in one place (`nextReviewText`). */
export type NextReview = { kind: "paused" } | { kind: "new" } | { kind: "today" } | { kind: "days"; days: number };

/** Whole study days from now (a day starts at 4 am). */
export function nextReview({ state, due, paused }: Pick<Card, "state" | "due" | "paused">, now: number): NextReview {
  if (paused) return { kind: "paused" };
  if (state === "new" || due === null) return { kind: "new" };
  const days = daysAhead(due, now);
  return days <= 0 ? { kind: "today" } : { kind: "days", days };
}

/** `paused`, `new`, `today`, `in 1 day`, `in 3 days`. */
export function nextReviewText(next: NextReview): string {
  if (next.kind !== "days") return next.kind;
  return next.days === 1 ? "in 1 day" : `in ${next.days} days`;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The wait until the next review, short: `1m`, `3h`, `4d`, `2mo`, `1.5y`. Under a minute counts as 1m. */
export function formatInterval(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))}m`;
  if (ms < DAY) return `${Math.round(ms / HOUR)}h`;
  const days = Math.round(ms / DAY);
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${Number((days / 365).toFixed(1))}y`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The line on Done for today: `47 cards in 14 minutes.` A run is at least 1 minute long. */
export const doneLine = (cards: number, ms: number) => `${plural(cards, "card")} in ${plural(Math.max(1, Math.round(ms / MINUTE)), "minute")}.`;

export const RATING_LABEL: Record<Rating, string> = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" };

/** The toast after Undo: `Undid Good on huske`. */
export const undoneText = (rating: Rating, front: string) => `Undid ${RATING_LABEL[rating]} on ${front}`;
