import { useSyncExternalStore } from "react";

/**
 * What banki knows about backups, kept in this browser: `saved` (a backup, and no change since), `changed`
 * (a backup, then a change) or nothing (no backup yet). It only drives a small hint, so a browser that
 * refuses to store it just shows the hint more often.
 */
type State = "saved" | "changed" | null;

const KEY = "banki.backup";
const listeners = new Set<() => void>();

const read = (): State => {
  try {
    const value = localStorage.getItem(KEY);
    return value === "saved" || value === "changed" ? value : null;
  } catch {
    return null;
  }
};

let state = read();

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

/** A backup was saved, or one was restored: what is here now is what the file holds. */
export const noteBackup = () => set("saved");

/** Data changed. Only a state that had a backup moves to `changed`. */
export const noteChange = () => {
  if (state === "saved") set("changed");
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // Another tab may save a backup.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      state = read();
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
