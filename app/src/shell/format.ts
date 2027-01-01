import { daysAhead, type Card, type Rating, type Said } from "../engine";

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

/** The line on Done for today: when the next card comes. `Next card due at 14:30.` · `tomorrow` · `in 3 days`. */
export function nextDueLine(due: number, now: number): string {
  const days = daysAhead(due, now);
  if (days <= 0) return `Next card due at ${new Date(due).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`;
  return days === 1 ? "Next card due tomorrow." : `Next card due in ${days} days.`;
}

/** The Decks header: what Study will give today, across all decks. */
export function todayLine(due: number, fresh: number): string {
  if (due > 0) return `${formatCount(due)} due today${fresh > 0 ? ` · ${formatCount(fresh)} new` : ""}`;
  if (fresh > 0) return `${formatCount(fresh)} new ${fresh === 1 ? "card" : "cards"} ready`;
  return "Nothing to study today.";
}

/** The Deck screen's sub-line: `143 cards · 3 due · 10 new`. New is what Study gives today, not all new cards. */
export function deckLine(cards: number, due: number, fresh: number, hidden = 0): string {
  const parts = [cardCount(cards)];
  if (due > 0) parts.push(`${formatCount(due)} due`);
  if (fresh > 0) parts.push(`${formatCount(fresh)} new`);
  if (cards > hidden && due === 0 && fresh === 0) parts.push("all done for today");
  if (hidden > 0) parts.push(`${formatCount(hidden)} banki can't show`);
  return parts.join(" · ");
}

/** The tag on a card row on a phone. No tag for a new card: that is the plain case. */
export function cardTag(card: Pick<Card, "state" | "due" | "paused">, now: number): string | null {
  const next = nextReview(card, now);
  if (next.kind === "new") return null;
  if (next.kind === "paused") return "paused";
  if (card.state === "learning" || card.state === "relearning") return "learning";
  return next.kind === "today" ? "due" : nextReviewText(next);
}

/** The back of a card for a row: when it starts with the front ("å bo – bor, bodde"), the front is not said twice. */
export function backPreview(front: string, back: string, max = 80): string {
  const rest = back.startsWith(front) && back.length > front.length ? back.slice(front.length).replace(/^[\s\u2013\u2014:,;.-]+/, "") : back;
  const text = rest || back;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The first words of a card row. A picture card with no title is "Picture". */
export const rowFront = (card: Pick<Card, "occlusion">, front: string): string => (card.occlusion && front === "" ? "Picture" : front);

/** The second words of a card row. The cards of one picture have the same words, so the box number tells them apart. */
export const rowBack = (card: Pick<Card, "occlusion">, front: string, back: string): string =>
  card.occlusion ? `Box ${card.occlusion.place} of ${card.occlusion.count}` : backPreview(front, back);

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

/** The button for a card that the person knows already. */
export const KNOW = "Known";

/** The toast after Undo: `Undid Good on huske`. */
export const undoneText = (rating: Said, front: string) => `Undid ${rating === "known" ? KNOW : RATING_LABEL[rating]} on ${front}${/[.!?…]$/.test(front) ? "" : "."}`;

/** The name of a backup file, from the local date: `banki-backup-2026-12-18.banki`. */
export function backupFileName(now: number): string {
  const d = new Date(now);
  const two = (n: number) => String(n).padStart(2, "0");
  return `banki-backup-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.banki`;
}

/** The time of the last backup, local, short: `18 Dec, 14:02`. */
export const backupTimeText = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/** A deck name as a file name: the characters a file system refuses become a dash. */
export const apkgFileName = (name: string) => `${name.replace(/[\\/:*?"<>|]/g, "-")}.apkg`;
export const csvFileName = (name: string) => apkgFileName(name).replace(/apkg$/, "csv");
