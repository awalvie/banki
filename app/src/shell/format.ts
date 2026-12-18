import type { Card } from "../engine";

const DAY = 86_400_000;

/**
 * The "Next review" text: `new`, `today` or `in 3 days`.
 * Whole days from now. The scheduler ticket will use the real 4 am day edge.
 */
export function nextReview({ state, due }: Pick<Card, "state" | "due">, now: number): string {
  if (state === "new" || due === null) return "new";
  const days = Math.ceil((due - now) / DAY);
  if (days <= 0) return "today";
  return days === 1 ? "in 1 day" : `in ${days} days`;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");
