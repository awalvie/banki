import { useSyncExternalStore } from "react";
import { RATINGS_PER_HINT } from "./backup-rules";

export { RATINGS_PER_HINT };

/**
 * What banki knows about backups, kept in this browser: `saved` (a backup, and no change since), `changed`
 * (a backup, then a change) or nothing (no backup yet). It only drives a small hint, so a browser that
 * refuses to store it just shows the hint more often.
 */
type State = "saved" | "changed" | null;

const KEY = "banki.backup";
/** When the last backup file was saved (ms). A restore does not change it. */
const AT_KEY = "banki.backup.at";
/** Since when the ratings are in no backup file (ms): the last backup or restore. */
const SINCE_KEY = "banki.backup.since";
const listeners = new Set<() => void>();

const read = (): State => {
  try {
    const value = localStorage.getItem(KEY);
    return value === "saved" || value === "changed" ? value : null;
  } catch {
    return null;
  }
};

const readTime = (key: string): number | null => {
  try {
    const at = Number(localStorage.getItem(key));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
};

let state = read();
let savedAt = readTime(AT_KEY);
let since = 0;

const storeTime = (key: string, time: number) => {
  try {
    localStorage.setItem(key, String(time));
  } catch {
    // Not stored. It holds until the page closes.
  }
};

const startCount = (time: number) => {
  since = time;
  storeTime(SINCE_KEY, time);
};
// A browser from before the count has no start: its last backup, or now.
if (readTime(SINCE_KEY) !== null) since = readTime(SINCE_KEY)!;
else startCount(savedAt ?? Date.now());

const set = (next: State) => {
  state = next;
  try {
    if (next) localStorage.setItem(KEY, next);
    else localStorage.removeItem(KEY);
  } catch {
    // Not stored. The state still holds until the page closes.
  }
  listeners.forEach((l) => l());
};

/** A backup was restored: what is here now is what the file holds. */
export const noteRestored = () => {
  startCount(Date.now());
  set("saved");
};

/** A backup file was saved at `now`. */
export const noteBackup = (now: number) => {
  savedAt = now;
  storeTime(AT_KEY, now);
  startCount(now);
  set("saved");
};

/** The decks of a login went with its sign out, and what is known about their backup goes too. */
export const forgetBackup = () => {
  savedAt = null;
  try {
    localStorage.removeItem(AT_KEY);
  } catch {
    // Not stored.
  }
  startCount(Date.now());
  set(null);
};

/** Data changed. Only a state that had a backup moves to `changed`. */
export const noteChange = () => {
  if (state === "saved") set("changed");
};

/** Move to `changed` after many ratings. `count` gives the ratings since a time. */
export const noteRatings = async (count: (time: number) => Promise<number>) => {
  if (state !== "saved") return;
  const from = since;
  // A backup or a restore while this counted starts the count again.
  if ((await count(from)) >= RATINGS_PER_HINT && from === since) noteChange();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // Another tab may save a backup.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === AT_KEY || e.key === SINCE_KEY) {
      state = read();
      savedAt = readTime(AT_KEY);
      since = readTime(SINCE_KEY) ?? since;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

export const useBackupState = () => useSyncExternalStore(subscribe, () => state);

/** When the last backup file was saved (ms), or null if none was. */
export const useBackupAt = () => useSyncExternalStore(subscribe, () => savedAt);
