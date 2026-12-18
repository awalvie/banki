import { useEffect, useRef } from "react";

/**
 * Screen keys. This is the only place that listens for keys.
 * They are off while you type, and while a dialog or menu is open.
 */
export function useKeys(map: Record<string, (e: KeyboardEvent) => void>) {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const key = (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
      latest.current[key]?.(e);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
