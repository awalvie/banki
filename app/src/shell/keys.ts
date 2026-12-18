import { useEffect, useRef } from "react";

/** The name a key press has in a `useKeys` map: `a`, `Escape`, `Ctrl+Enter`, `Ctrl+Shift+Enter`. */
export function keyName(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey">): string {
  const named = e.key.length > 1;
  return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (named && e.shiftKey ? "Shift+" : "") + (named ? e.key : e.key.toLowerCase());
}

type Situation = { key: string; ctrl: boolean; typing: boolean; dialogOpen: boolean; inDialog: boolean };

/**
 * Whether a key press may run a screen key.
 * A screen's keys are off while you type (except Esc, which is never text) and while a dialog or menu is open.
 * A dialog that owns its keys (the card editor) uses `inDialog`: they work in the dialog, but while you type
 * only a Ctrl combo gets through, so plain letters stay text.
 */
export function mayRun({ key, ctrl, typing, dialogOpen, inDialog }: Situation): boolean {
  if (inDialog) return !typing || ctrl;
  if (typing) return key === "Escape";
  return !dialogOpen;
}

/** Screen keys. This is the only place that listens for keys. */
export function useKeys(map: Record<string, (e: KeyboardEvent) => void>, { inDialog = false } = {}) {
  const latest = useRef(map);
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
