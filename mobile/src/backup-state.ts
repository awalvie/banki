import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { RATINGS_PER_HINT } from "../../app/src/shell/backup-rules";

/**
 * What banki knows about backups, kept in a small file: `saved` (a backup, and no change since), `changed` (a backup,
 * then a change) or nothing (no backup yet). `at` is when the last backup was made; a restore does not change it.
 * `since` is the last backup or restore: the ratings after it are in no file.
 * The same rules as app/src/shell/backup-state.ts, which keeps them in the browser.
 */
type Saved = { state: "saved" | "changed" | null; at: number | null; since?: number };

const file = () => new File(Paths.document, "backup-state.json");

const read = (): Saved => {
  try {
    return JSON.parse(file().textSync()) as Saved;
  } catch {
    return { state: null, at: null };
  }
};

let value: Saved | undefined;
// A file from before the count has no start: its last backup, or now.
const current = () => {
  if (!value) {
    value = read();
    if (value.state && value.since === undefined) set({ ...value, since: value.at ?? Date.now() });
  }
  return value;
};
const listeners = new Set<() => void>();

function set(next: Saved) {
  value = next;
  try {
    file().writeSync(JSON.stringify(next));
  } catch (e) {
    // Not stored. It holds until the app closes.
    console.error(e);
  }
  listeners.forEach((l) => l());
}

export const noteBackup = (now: number) => set({ state: "saved", at: now, since: now });
export const noteRestored = () => set({ ...current(), state: "saved", since: Date.now() });
/** Data changed. Only a state that had a backup moves to `changed`. */
export const noteChange = () => {
  if (current().state === "saved") set({ ...current(), state: "changed" });
};

/** Move to `changed` after many ratings. `count` gives the ratings since a time. */
export const noteRatings = async (count: (time: number) => Promise<number>) => {
  const { state, since } = current();
  if (state !== "saved") return;
  // A backup or a restore while this counted starts the count again.
  if ((await count(since!)) >= RATINGS_PER_HINT && since === current().since) noteChange();
};

export const useBackupState = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, current);
