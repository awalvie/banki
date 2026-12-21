import { Text } from "react-native";
import type { ReactNode } from "react";
import { font, useTheme } from "./theme";

export function BandTitle({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  return <Text accessibilityRole="header" style={{ fontFamily: font.displayBlack, fontSize: s.text2xl, color: c.text }}>{children}</Text>;
}

export function BandLine({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  return <Text style={{ fontFamily: font.ui, fontSize: s.textLg, color: c.textMutedStrong, marginTop: s.space2 }}>{children}</Text>;
}
