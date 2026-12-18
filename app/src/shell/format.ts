import type { Card } from "../engine";

const DAY = 86_400_000;

/** When a card is next reviewed: as data, so the text is made in one place (`nextReviewText`). */
export type NextReview = { kind: "new" } | { kind: "today" } | { kind: "days"; days: number };

/** Whole days from now. The scheduler ticket will use the real 4 am day edge. */
export function nextReview({ state, due }: Pick<Card, "state" | "due">, now: number): NextReview {
  if (state === "new" || due === null) return { kind: "new" };
  const days = Math.ceil((due - now) / DAY);
  return days <= 0 ? { kind: "today" } : { kind: "days", days };
}

/** `new`, `today`, `in 1 day`, `in 3 days`. */
export function nextReviewText(next: NextReview): string {
  if (next.kind !== "days") return next.kind;
  return next.days === 1 ? "in 1 day" : `in ${next.days} days`;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");
