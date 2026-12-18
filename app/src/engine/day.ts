/** The day starts at 4 am local time, so a late-night session still counts for the day before. */
const DAY_STARTS_AT = 4;

/** When the study day that holds `ms` began (UTC ms). */
export function dayStart(ms: number): number {
  const d = new Date(ms);
  if (d.getHours() < DAY_STARTS_AT) d.setDate(d.getDate() - 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), DAY_STARTS_AT).getTime();
}

/** When the study day after the one that holds `ms` begins. */
export function nextDayStart(ms: number): number {
  const d = new Date(dayStart(ms));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, DAY_STARTS_AT).getTime();
}

/** How many study days from the day of `now` to the day of `ms`. 0 is today, negative is the past. */
export function daysAhead(ms: number, now: number): number {
  return Math.round((dayStart(ms) - dayStart(now)) / 86_400_000);
}
