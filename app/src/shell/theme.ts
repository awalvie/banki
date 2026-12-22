import { useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";

const STORAGE_KEY = "banki-theme";
const NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const isPref = (v: unknown): v is ThemePref => v === "system" || v === "light" || v === "dark";

/** The saved choice. `?theme=dark` in the address wins, for screenshots. */
export function readThemePref(): ThemePref {
  const fromAddress = new URLSearchParams(location.search).get("theme");
  if (isPref(fromAddress)) return fromAddress;
  const saved = localStorage.getItem(STORAGE_KEY);
  return isPref(saved) ? saved : "system";
}

const systemIsDark = () => matchMedia("(prefers-color-scheme: dark)").matches;

export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && systemIsDark());
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}

export type Theme = { pref: ThemePref; set: (pref: ThemePref) => void; step: () => void };

/**
 * The theme choice, and ways to set it: any one, or the next of system, light, dark. Call it once, in the Shell.
 * It stays in localStorage and not in the store: it belongs to one device, and the first paint needs it (ADR 0015).
 */
export function useTheme(): Theme {
  const [pref, setPref] = useState(readThemePref);

  useEffect(() => {
    applyTheme(pref);
    if (pref !== "system") return;
    const query = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [pref]);

  const set = (next: ThemePref) => {
    localStorage.setItem(STORAGE_KEY, next);
    setPref(next);
  };
  return { pref, set, step: () => set(NEXT[pref]) };
}
