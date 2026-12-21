import { fromStudyTime } from "../day";

/** What Anki needs to turn a day number into a date. All from the file. */
export interface DayCounter {
  /** When the collection was made, unix seconds. */
  crt: number;
  /** Minutes west of UTC at that time (Oslo in summer is -120). */
  creationOffset: number;
  /** The hour a day starts. */
  rollover: number;
}

/** Anki's default when the file does not say. */
export const DEFAULT_ROLLOVER = 4;

/**
 * Anki counts review days from the day the collection was made. Returns when banki's study day of that
 * calendar date starts (4 am local), as unix ms. The file's offset gives the date of its first day.
 * Its rollover hour does not move a date, so banki does not use it.
 */
export function dayStart(day: number, { crt, creationOffset }: DayCounter): number {
  // Shift the clock by the offset, so the UTC fields read as local time there.
  const created = new Date((crt - creationOffset * 60) * 1000);
  return fromStudyTime(Date.UTC(created.getUTCFullYear(), created.getUTCMonth(), created.getUTCDate() + day));
}

const FIRST_UNIX_SECONDS_VALUE = 1_000_000_000;

/**
 * `due` of a studied card is days (review, and learn steps of a day or more)
 * or unix seconds (learn steps in minutes). No day count gets this large.
 */
export const studiedDueToMs = (due: number, counter: DayCounter): number =>
  due > FIRST_UNIX_SECONDS_VALUE ? due * 1000 : dayStart(due, counter);
