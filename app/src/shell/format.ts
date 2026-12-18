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

/** A full deck name for the screen: "Norsk::Verb" is shown as "Norsk › Verb". */
export const pathLabel = (path: string) => path.replaceAll("::", " › ");

/** A deck's name for a line of text: its own part ("Verb"), or "Norsk › Verb" when another deck has the same name. */
export function deckLabel(decks: { name: string; path: string }[], deck: { name: string; path: string }): string {
  return decks.filter((d) => d.name === deck.name).length > 1 ? pathLabel(deck.path) : deck.name;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");

/** `1 card`, `1,240 cards`. */
export const cardCount = (n: number) => `${formatCount(n)} ${n === 1 ? "card" : "cards"}`;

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

/** The name of a backup file, from the local date: `banki-backup-2026-12-18.banki`. */
export function backupFileName(now: number): string {
  const d = new Date(now);
  const two = (n: number) => String(n).padStart(2, "0");
  return `banki-backup-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.banki`;
}

/** The time of the last backup, local, short: `18 Dec, 14:02`. */
export const backupTimeText = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
