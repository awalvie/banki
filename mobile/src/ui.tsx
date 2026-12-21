import { Pressable, Text, type ViewStyle } from "react-native";
import { font, useTheme } from "./theme";

/** The stand-alone pill button. `primary` is the one main action. */
export function Pill({ label, onPress, primary = true }: { label: string; onPress: () => void; primary?: boolean }) {
  const { c, s } = useTheme();
  const style: ViewStyle = { height: s.controlH, borderRadius: 999, paddingHorizontal: s.space6, alignItems: "center", justifyContent: "center", backgroundColor: primary ? c.accent : c.control, borderWidth: !primary && c.control === "transparent" ? 1.5 : 0, borderColor: c.line };
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [style, pressed && { opacity: 0.85 }]}>
      <Text style={{ fontFamily: font.display, fontSize: s.textMd, color: primary ? c.onAccent : c.text }}>{label}</Text>
    </Pressable>
  );
}
