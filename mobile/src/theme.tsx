import { useColorScheme } from "react-native";
import { dark, light, size } from "./theme.generated";

export type Colors = { [K in keyof typeof light]: string };

/** Display words, titles and buttons use Gabarito. All other text uses Onest. */
export const font = {
  display: "Gabarito-700",
  displayBlack: "Gabarito-800",
  ui: "Onest-400",
  uiMedium: "Onest-500",
  uiBold: "Onest-600",
} as const;

export const fontFiles = {
  "Gabarito-400": require("../assets/fonts/Gabarito-400.ttf"),
  "Gabarito-600": require("../assets/fonts/Gabarito-600.ttf"),
  "Gabarito-700": require("../assets/fonts/Gabarito-700.ttf"),
  "Gabarito-800": require("../assets/fonts/Gabarito-800.ttf"),
  "Onest-400": require("../assets/fonts/Onest-400.ttf"),
  "Onest-500": require("../assets/fonts/Onest-500.ttf"),
  "Onest-600": require("../assets/fonts/Onest-600.ttf"),
};

/** The colours for the phone's light or dark setting, and the sizes. */
export function useTheme() {
  const isDark = useColorScheme() === "dark";
  return { c: (isDark ? dark : light) as Colors, isDark, s: size };
}

export type Cover = "sun" | "mist" | "peach";

/** A deck's cover changes the sky (and, for peach, the land), as in app/src/shell/shell.css. */
export function sceneColors(c: Colors, isDark: boolean, cover: Cover) {
  const scene = { sky: c.nSky, sun: c.nSun, dot: c.nDot, far: c.nFar, near: c.nNear, water: c.nWater, land: c.nLand, cabin: c.nCabin, roof: c.nRoof, win: c.nWin };
  if (cover === "mist") scene.sky = isDark ? c.surface : c.mist;
  if (cover === "peach") {
    scene.sky = isDark ? c.nLand : c.peach;
    if (!isDark) scene.land = c.sun;
  }
  return scene;
}
