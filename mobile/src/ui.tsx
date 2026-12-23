import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { font, useTheme } from "./theme";

/** The stand-alone pill button. `primary` is the one main action; the other style is an ink ring (components/Button.css). */
export function Pill({ label, onPress, primary = true, disabled = false, small = false, danger = false, style }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; /** The toolbar size (.btn-sm). */ small?: boolean; danger?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c, s } = useTheme();
  const look: ViewStyle = { minHeight: small ? 44 : s.controlH, borderRadius: s.radiusPill, paddingHorizontal: small ? s.space5 : s.space6, alignItems: "center", justifyContent: "center", backgroundColor: danger ? c.dangerFill : primary ? c.accent : "transparent", borderWidth: primary || danger ? 0 : 2, borderColor: c.text, opacity: disabled ? 0.45 : 1 };
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [look, style, pressed && { opacity: 0.85 }]}>
      <Text style={{ fontFamily: font.display, fontSize: small ? s.textSm : s.textMd, textAlign: "center", color: danger ? c.onDanger : primary ? c.onAccent : c.text }}>{label}</Text>
    </Pressable>
  );
}

/** A quiet button on a toolbar (.btn-quiet). `danger`: red words. */
export function Quiet({ label, onPress, disabled = false, danger = false, style }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c, s, isDark } = useTheme();
  const look: ViewStyle = { minHeight: 44, borderRadius: s.radiusMd, paddingHorizontal: s.space2, paddingVertical: s.space2, alignItems: "center", justifyContent: "center", backgroundColor: isDark ? "transparent" : c.bgSunk, borderWidth: isDark ? 1.5 : 0, borderColor: c.line, opacity: disabled ? 0.45 : 1 };
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [look, style, pressed && { opacity: 0.75 }]}>
      <Text style={{ fontFamily: font.display, fontSize: s.textSm, textAlign: "center", color: danger ? c.dangerText : c.text }}>{label}</Text>
    </Pressable>
  );
}

/** A choice or a filter (.bk-chip). `raised`: it stands on a sunk panel. */
export function Chip({ label, on, onPress, role = "togglebutton", raised = false, name, children }: { label: string; on: boolean; onPress: () => void; role?: "togglebutton" | "radio" | "button"; raised?: boolean; /** The screen reader's words, when they differ. */ name?: string; children?: ReactNode }) {
  const { c, s } = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "button" ? undefined : { checked: on }}
      accessibilityLabel={name ?? label}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: s.space2, minHeight: 44, minWidth: 44, maxWidth: "100%", paddingHorizontal: s.space4, borderRadius: s.radiusPill, backgroundColor: on ? c.text : raised ? c.surface : c.bgSunk, opacity: pressed ? 0.75 : 1 })}
    >
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.display, fontSize: s.textSm, color: on ? c.bg : c.text }}>{label}</Text>
      {children}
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
