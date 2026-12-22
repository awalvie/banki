/** The day starts at 4 am local time, so a late-night session still counts for the day before. */
const DAY_STARTS_AT = 4;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** When the study day that holds `ms` began (UTC ms). */
export function dayStart(ms: number): number {
  const d = new Date(ms);
  if (d.getHours() < DAY_STARTS_AT) d.setDate(d.getDate() - 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), DAY_STARTS_AT).getTime();
}

/** When the study day `days` after the one that holds `ms` begins. Negative is before. */
export function dayStartAfter(ms: number, days: number): number {
  const d = new Date(dayStart(ms));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, DAY_STARTS_AT).getTime();
}

/** When the study day after the one that holds `ms` begins. */
export function nextDayStart(ms: number): number {
  return dayStartAfter(ms, 1);
}

/** SQL for the study day of a time column (UTC ms), as a julian day number: the difference of two is a count of days. */
export const studyDaySql = (column: string) => `julianday(date(${column} / 1000, 'unixepoch', 'localtime', '-${DAY_STARTS_AT} hours'))`;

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
export const toStudyTime = (ms: number): number => ms - new Date(ms).getTimezoneOffset() * 60_000 - DAY_STARTS_AT * HOUR;

/** When the local clock shows what the study clock shows at `study`. */
export function fromStudyTime(study: number): number {
  const d = new Date(study + DAY_STARTS_AT * HOUR);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()).getTime();
}
