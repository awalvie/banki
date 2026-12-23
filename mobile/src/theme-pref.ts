import Storage from "expo-sqlite/kv-store";
import { useState } from "react";
import { Appearance } from "react-native";
import type { ThemePref } from "../../app/src/shell/theme";

// The theme choice of this phone (app/src/shell/theme.ts). Not in the decks: it belongs to one device (ADR 0015).
// `Appearance` gives the choice to every `useColorScheme`, so to the whole app and the card face.

const KEY = "banki-theme";
const isPref = (v: unknown): v is ThemePref => v === "system" || v === "light" || v === "dark";

const read = (): ThemePref => {
  try {
    const saved = Storage.getItemSync(KEY);
    return isPref(saved) ? saved : "system";
  } catch (e) {
    console.error(e);
    return "system";
  }
};

const apply = (pref: ThemePref) => Appearance.setColorScheme(pref === "system" ? "unspecified" : pref);

let value = read();
// With no choice the phone's setting stands, and there is nothing to set.
if (value !== "system") apply(value);

export function useThemePref(): [ThemePref, (pref: ThemePref) => void] {
  const [pref, setPref] = useState(value);
  const set = (next: ThemePref) => {
    value = next;
    setPref(next);
    apply(next);
    try {
      Storage.setItemSync(KEY, next);
    } catch (e) {
      // Not stored. It holds until the app closes.
      console.error(e);
    }
  };
  return [pref, set];
}
