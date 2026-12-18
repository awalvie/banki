import { useEffect, useRef } from "react";

/** The name a key press has in a `useKeys` map: `a`, `Escape`, `Ctrl+Enter`, `Ctrl+Shift+Enter`. */
export function keyName(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey">): string {
  const named = e.key.length > 1;
  return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (named && e.shiftKey ? "Shift+" : "") + (named ? e.key : e.key.toLowerCase());
}

/** What a key is called in the keys list and what it does. `null`: it shares the row of another key (1 to 4). */
export type KeyDoc = [label: string, does: string] | null;

/** The keys of one screen, with their words for the keys list. */
export type KeyGroup<K extends string = string> = {
  group: string;
  docs: readonly (readonly [key: K, doc: KeyDoc])[];
  /** Keys the browser or a component handles by itself (arrows, Tab). They are listed first. */
  native: [label: string, does: string][];
};

/** Name the keys of a screen once, in the order of the list. `useKeys` takes the handlers for exactly these keys, and the keys list reads the words. */
export function defineKeys<const P extends readonly (readonly [string, KeyDoc])[]>(group: string, docs: P, native: [string, string][] = []): KeyGroup<P[number][0]> {
  return { group, docs: docs as KeyGroup<P[number][0]>["docs"], native };
}

/** The rows of the keys list for one group. */
export function keyRows({ docs, native }: KeyGroup): [label: string, does: string][] {
  return [...native, ...docs.map(([, doc]) => doc).filter((d): d is [string, string] => d !== null)];
}

type Situation = { key: string; ctrl: boolean; typing: boolean; dialogOpen: boolean; inDialog: boolean };

/**
 * Whether a key press may run a screen key.
 * A screen's keys are off while you type (except Esc, which is never text, and Ctrl combos) and while a dialog or menu is open. While you type in a dialog, no screen key runs.
 * A dialog that owns its keys (the card editor) uses `inDialog`: they work in the dialog, but while you type
 * only a Ctrl combo gets through, so plain letters stay text.
 */
export function mayRun({ key, ctrl, typing, dialogOpen, inDialog }: Situation): boolean {
  if (inDialog) return !typing || ctrl;
  if (typing) return !dialogOpen && (key === "Escape" || ctrl);
  return !dialogOpen;
}

/** Screen keys. This is the only place that listens for keys. The first argument ties the handlers to the keys list: a key with no words, or words with no key, fails to type-check. */
export function useKeys<K extends string>(_keys: KeyGroup<K>, map: Record<K, (e: KeyboardEvent) => void>, { inDialog = false } = {}) {
  const latest = useRef<Record<string, (e: KeyboardEvent) => void>>(map);
  latest.current = map;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey) return;
      const allowed = mayRun({
        key: e.key,
        ctrl: e.ctrlKey || e.metaKey,
        typing: (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]") !== null,
        dialogOpen: document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null,
        inDialog,
      });
      if (allowed) latest.current[keyName(e)]?.(e);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inDialog]);
}
