import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

/**
 * What banki knows about backups, kept in a small file: `saved` (a backup, and no change since), `changed` (a backup,
 * then a change) or nothing (no backup yet). `at` is when the last backup was made; a restore does not change it.
 * The same rules as app/src/shell/backup-state.ts, which keeps them in the browser.
 */
type Saved = { state: "saved" | "changed" | null; at: number | null };

const file = () => new File(Paths.document, "backup-state.json");

const read = (): Saved => {
  try {
    return JSON.parse(file().textSync()) as Saved;
  } catch {
    return { state: null, at: null };
  }
};

let value: Saved | undefined;
const current = () => (value ??= read());
const listeners = new Set<() => void>();

const set = (next: Saved) => {
  value = next;
  try {
    file().writeSync(JSON.stringify(next));
  } catch (e) {
    // Not stored. It holds until the app closes.
    console.error(e);
  }
  listeners.forEach((l) => l());
};

export const noteBackup = (now: number) => set({ state: "saved", at: now });
export const noteRestored = () => set({ ...current(), state: "saved" });
/** Data changed. Only a state that had a backup moves to `changed`. */
export const noteChange = () => {
  if (current().state === "saved") set({ ...current(), state: "changed" });
};

export const useBackupState = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, current);
