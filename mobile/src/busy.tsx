import { ActivityIndicator, Text, View } from "react-native";
import { font, useTheme } from "./theme";

/** Work with no count to show, in the panel the import uses. The spinner runs on even while the app's thread works. */
export function Busy({ line }: { line: string }) {
  const { c, s } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: s.space6, padding: s.space6, borderRadius: s.radiusXl, backgroundColor: c.bgSunk }}>
      <Text style={{ fontFamily: font.display, fontSize: s.textLg, textAlign: "center", color: c.text }}>{line}</Text>
      <ActivityIndicator size="large" color={c.progress} />
    </View>
  );
}

/** Lets the working state reach the screen before work that holds the app's thread. */
export const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
