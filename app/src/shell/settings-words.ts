import type { ThemePref } from "./theme";

// The words of the Settings page that the web and the phone app share.

export const THEMES: [ThemePref, string][] = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];
export const hourName = (hour: number) => (hour === 0 ? "Midnight" : `${hour} am`);
export const AIM_NOTE = "Higher means more reviews, from your next rating.";
