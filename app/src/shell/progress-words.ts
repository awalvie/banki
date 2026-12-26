import { LONG_DAYS, MIN_REVIEWS, type Progress } from "../engine";
import { cardCount, formatCount } from "./format";
import type { Bar } from "./progress-chart";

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

/** Where the cards you started are. New cards are in the line above: there can be thousands, and next to them all else is a dot. */
export const STAGE_LABEL: Record<Exclude<keyof Progress["stages"], "new">, string> = {
  learning: "Learning", short: `Known, under ${LONG_DAYS} days`, long: `Known, ${LONG_DAYS} days or more`, paused: "Paused",
};

/** Under the number of "How well you remember". */
export const recallLine = (reviews: number) => `remembered, in ${reviewCount(reviews)} of known cards in the last 30 days.`;
export const tooFewLine = (reviews: number) => `Shows after ${MIN_REVIEWS} reviews of cards you already know. So far: ${formatCount(reviews)}.`;
export const NOTHING_COMING = "Nothing due in the next 30 days.";
export const COMING_NOTE = "Today includes overdue cards. New cards are not counted.";
export const NOTHING_DONE = "No reviews in the last 30 days.";
export const studyTimeLine = (ms: number) => {
  const line = `${timeText(ms)} of study in the last 30 days.`;
  // "under 1 min" starts a sentence here, and only here.
  return line[0]!.toUpperCase() + line.slice(1);
};

export const comingLine = (total: number) => `${cardCount(total)} due in the next 30 days.`;

type Stages = Progress["stages"];
export type StageKey = keyof typeof STAGE_LABEL;

/** "30 cards started · 10,190 new". A paused card can be of either kind, so it is only in its own row. */
export const startedLine = (s: Stages) => `${cardCount(s.learning + s.short + s.long)} started · ${formatCount(s.new)} new`;

/** The rows of "Where your cards are", each with its share of the largest one. None before the first card is started. */
export function stageRows(stages: Stages): { key: StageKey; cards: number; share: number }[] {
  const keys = (Object.keys(STAGE_LABEL) as StageKey[]).filter((k) => k !== "paused" || stages.paused > 0);
  const max = Math.max(...keys.map((k) => stages[k]));
  return max === 0 ? [] : keys.map((key) => ({ key, cards: stages[key], share: stages[key] / max }));
}

/** The big numbers of Today: cards answered, study time and cards still due. */
export function todayNumbers({ done, coming }: Pick<Progress, "done" | "coming">): { value: string; label: string }[] {
  const today = done.at(-1)!;
  return [
    { value: formatCount(today.cards), label: today.cards === 1 ? "card done" : "cards done" },
    { value: today.ms > 0 && today.ms < 60_000 ? "< 1 min" : timeText(today.ms), label: "of study" },
    { value: formatCount(coming[0]!.cards), label: "still due" },
  ];
}

/** A chart shows at least this many days, and more only when they hold something. */
const FEWEST_DAYS = 7;
const weekday = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "short" });
const bar = (day: number, isToday: boolean, cards: number, text: string): Bar => ({
  value: cards, name: isToday ? "Today" : dayName(day), text, short: isToday ? "Today" : weekday(day), top: cards > 0 ? formatCount(cards) : "",
});

/** The days ahead, to the last one with cards. The picked one is the first with cards. */
export function comingBars(coming: Progress["coming"]): { bars: Bar[]; start: number } {
  const last = coming.reduce((at, d, i) => (d.cards > 0 ? i : at), 0);
  const bars = coming.slice(0, Math.max(FEWEST_DAYS, last + 1)).map((d, i) => bar(d.day, i === 0, d.cards, cardCount(d.cards)));
  return { bars, start: Math.max(0, coming.findIndex((d) => d.cards > 0)) };
}

/** The days behind, from the first one with an answer. Today is last, and picked. */
export function doneBars(done: Progress["done"]): { bars: Bar[]; start: number } {
  const first = done.findIndex((d) => d.cards > 0);
  const days = done.slice(Math.min(first < 0 ? done.length : first, done.length - FEWEST_DAYS));
  const bars = days.map((d, i) => bar(d.day, i === days.length - 1, d.cards, d.cards > 0 ? `${cardCount(d.cards)} · ${timeText(d.ms)}` : cardCount(0)));
  return { bars, start: bars.length - 1 };
}
