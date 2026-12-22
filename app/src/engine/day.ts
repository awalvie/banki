/** The hour a study day starts, local time, when nobody picked one: a late-night session still counts for the day before. */
export const DEFAULT_DAY_START = 4;
/*
 * The one place that holds the hour. It is a choice in the store (`settings.ts`), and `loadSettings` puts it
 * here. Each JavaScript context (the page, the store's worker) has its own copy, so each loads it before use.
 */
let startsAt = DEFAULT_DAY_START;
export const dayStartHour = () => startsAt;
export const setDayStartHour = (hour: number) => void (startsAt = hour);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * For a time that is exactly the start of a study day with the hour `from`: the start of the same study day with
 * the hour `to`. null for every other time. An hour that the clock skips that night starts when the clock goes on.
 */
export function sameDayStart(ms: number, from: number, to: number): number | null {
  const d = new Date(ms);
  const at = (hour: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime();
  return at(from) === ms ? at(to) : null;
}

/** When the study day that holds `ms` began (UTC ms). */
export function dayStart(ms: number): number {
  const d = new Date(ms);
  if (d.getHours() < startsAt) d.setDate(d.getDate() - 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), startsAt).getTime();
}

/** When the study day `days` after the one that holds `ms` begins. Negative is before. */
export function dayStartAfter(ms: number, days: number): number {
  const d = new Date(dayStart(ms));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, startsAt).getTime();
}

/** When the study day after the one that holds `ms` begins. */
export function nextDayStart(ms: number): number {
  return dayStartAfter(ms, 1);
}

/** SQL for the study day of a time column (UTC ms), as a julian day number: the difference of two is a count of days. */
export const studyDaySql = (column: string) => `julianday(date(${column} / 1000, 'unixepoch', 'localtime', '-${startsAt} hours'))`;

/** How many study days from the day of `now` to the day of `ms`. 0 is today, negative is the past. */
export function daysAhead(ms: number, now: number): number {
  return Math.round((dayStart(ms) - dayStart(now)) / DAY);
}

/*
 * The study clock is the local clock, read as if it was UTC and moved back by the hour a day starts.
 * So its UTC date is the study day. ts-fsrs counts UTC days: it gets study times, and it then counts study days.
 * Only the offset of each moment is used, so a clock change between two moments does no harm.
 */

/** The study clock at `ms` (UTC ms). */
export const toStudyTime = (ms: number): number => ms - new Date(ms).getTimezoneOffset() * 60_000 - startsAt * HOUR;

/** When the local clock shows what the study clock shows at `study`. */
export function fromStudyTime(study: number): number {
  const d = new Date(study + startsAt * HOUR);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()).getTime();
}
