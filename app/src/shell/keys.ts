import { useEffect, useRef } from "react";

/** The name a key press has in a `useKeys` map: `a`, `Escape`, `Ctrl+Enter`, `Ctrl+Shift+Enter`. */
export function keyName(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey">): string {
  const named = e.key.length > 1;
  return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (named && e.shiftKey ? "Shift+" : "") + (named ? e.key : e.key.toLowerCase());
}

/**
 * Screen keys. This is the only place that listens for keys.
 * They are off while you type, and while a dialog or menu is open.
 * A dialog that owns its keys (the card editor) passes `inDialog` to get them back.
 */
export function useKeys(map: Record<string, (e: KeyboardEvent) => void>, { inDialog = false } = {}) {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey) return;
      if (!inDialog) {
        const target = e.target as HTMLElement;
        if (target.closest("input, textarea, select, [contenteditable]")) return;
        if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      }
      latest.current[keyName(e)]?.(e);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inDialog]);
}
