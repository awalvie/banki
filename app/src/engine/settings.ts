import { DEFAULT_DAY_START, sameDayStart, setDayStartHour } from "./day";
import { NO_STUDY_OPTIONS } from "./study-options";
import type { Statement, Store } from "./store";

/*
 * The choices for the whole app (ADR 0015). They are rows of the `setting` table, so a backup carries them.
 * The theme is not here: it belongs to one device (`shell/theme.ts`).
 */

/** How well to remember, in percent (FSRS: desired retention). A few steps, not a free number. */
export const AIMS = [80, 85, 90, 95] as const;
export type Aim = (typeof AIMS)[number];

/** The hours a study day can start at. */
export const DAY_START_HOURS = [0, 1, 2, 3, 4, 5, 6];

export type Settings = {
  /** New cards a day of a new deck. A deck keeps its own number. */
  newPerDay: number;
  aim: Aim;
  /** The local hour a study day starts. */
  dayStartsAt: number;
  /** A new top deck plays sound automatically. */
  speakAuto: boolean;
};

export const DEFAULT_SETTINGS: Settings = { newPerDay: 10, aim: 90, dayStartsAt: DEFAULT_DAY_START, speakAuto: NO_STUDY_OPTIONS.speakAuto };

/** The name of each choice in the table. */
const NAME: Record<keyof Settings, string> = { newPerDay: "new_per_day", aim: "aim", dayStartsAt: "day_starts_at", speakAuto: "speak_auto" };

const VALID: Record<keyof Settings, (value: number) => boolean> = {
  newPerDay: (v) => Number.isSafeInteger(v) && v >= 0,
  aim: (v) => (AIMS as readonly number[]).includes(v),
  dayStartsAt: (v) => DAY_START_HOURS.includes(v),
  speakAuto: (v) => v === 0 || v === 1,
};

const KEYS = Object.keys(NAME) as (keyof Settings)[];

/**
 * Reads the choices, and gives `day.ts` the hour a day starts. A choice with no row, or with a value that
 * banki does not offer (a backup file can hold anything), is its default.
 */
export async function loadSettings(store: Store): Promise<Settings> {
  const rows = new Map((await store.all<{ name: string; value: number }>("SELECT name, value FROM setting")).map((r) => [r.name, r.value]));
  const read = (key: keyof Settings) => {
    const value = rows.get(NAME[key]);
    return value !== undefined && VALID[key](value) ? value : Number(DEFAULT_SETTINGS[key]);
  };
  const settings: Settings = { newPerDay: read("newPerDay"), aim: read("aim") as Aim, dayStartsAt: read("dayStartsAt"), speakAuto: read("speakAuto") === 1 };
  setDayStartHour(settings.dayStartsAt);
  return settings;
}

/**
 * A card from an import or a list is due at the start of its study day, to the millisecond. With a new hour it
 * stays on its day: it moves to the new start of that day (ADR 0015). Every other due time stays.
 */
async function moveDayStarts(store: Store, from: number, to: number): Promise<Statement[]> {
  // A start of a day is a whole minute in every time zone. New cards have no due time.
  const rows = await store.all<{ due: number }>("SELECT DISTINCT due FROM card WHERE state != 'new' AND due % 60000 = 0");
  return rows.flatMap(({ due }) => {
    const moved = sameDayStart(due, from, to);
    return moved === null || moved === due ? [] : [{ sql: "UPDATE card SET due = ? WHERE due = ? AND state != 'new'", params: [moved, due] }];
  });
}

/**
 * Saves the choices that `change` names, all or nothing. Throws for a value that banki does not offer.
 * A new hour of the day also moves the cards that are due at the start of a day, in the same transaction.
 */
export async function saveSettings(store: Store, change: Partial<Settings>): Promise<void> {
  const writes: Statement[] = KEYS.filter((key) => change[key] !== undefined).map((key) => {
    const value = Number(change[key]);
    if (!VALID[key](value)) throw new Error(`banki does not offer ${value} for ${NAME[key]}.`);
    return { sql: "INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", params: [NAME[key], value] };
  });
  if (change.dayStartsAt !== undefined) {
    const { dayStartsAt } = await loadSettings(store);
    if (change.dayStartsAt !== dayStartsAt) writes.push(...(await moveDayStarts(store, dayStartsAt, change.dayStartsAt)));
  }
  if (writes.length > 0) await store.batch(writes);
}

/** The stored study options of a new top deck. null: none, so it does what `NO_STUDY_OPTIONS` says. */
export const newDeckOptions = ({ speakAuto }: Settings): string | null =>
  speakAuto === NO_STUDY_OPTIONS.speakAuto ? null : JSON.stringify({ ...NO_STUDY_OPTIONS, speakAuto });
