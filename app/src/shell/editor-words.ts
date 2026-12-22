import type { Card } from "../engine";
import { nextReview } from "./format";

// The words of the card editor that the web and the phone both say.

export const FORMATTED_LINE = "This card has formatting. Keep the tags to keep it.";

/** One sentence from the same data the table shows. */
export const nextNote = (card: Pick<Card, "state" | "due" | "paused">, now: number) => {
  const next = nextReview(card, now);
  switch (next.kind) {
    case "paused": return "Paused, so it stays out of review.";
    case "new": return "New card, not seen yet.";
    case "today": return "Due today.";
    case "days": return `Next review in ${next.days === 1 ? "1 day" : `${next.days} days`}.`;
  }
};
