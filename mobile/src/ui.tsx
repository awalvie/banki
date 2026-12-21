import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { font, useTheme } from "./theme";

/** The stand-alone pill button. `primary` is the one main action; the other style is an ink ring (components/Button.css). */
export function Pill({ label, onPress, primary = true, disabled = false, style }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c, s } = useTheme();
  const look: ViewStyle = { minHeight: s.controlH, borderRadius: s.radiusPill, paddingHorizontal: s.space6, alignItems: "center", justifyContent: "center", backgroundColor: primary ? c.accent : "transparent", borderWidth: primary ? 0 : 2, borderColor: c.text, opacity: disabled ? 0.45 : 1 };
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [look, style, pressed && { opacity: 0.85 }]}>
      <Text style={{ fontFamily: font.display, fontSize: s.textMd, color: primary ? c.onAccent : c.text }}>{label}</Text>
    </Pressable>
  );
}

/** A quiet underlined link. */
export function Link({ label, onPress }: { label: string; onPress: () => void }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.accent, textDecorationLine: "underline" }}>{label}</Text>
    </Pressable>
  );
}

/** Two dialog buttons in one 50/50 row. */
export function ButtonRow({ children }: { children: ReactNode }) {
  const { s } = useTheme();
  return <View style={{ flexDirection: "row", gap: s.space3, marginTop: s.space2 }}>{children}</View>;
}
