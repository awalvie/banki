import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { ClipPath, Defs, G, Circle, Path, Rect } from "react-native-svg";
import { IconBackup, IconDecks, IconImport, IconProgress, IconSettings } from "./icons";
import { font, useTheme } from "./theme";

// The phone frame of app/src/shell/nav.tsx: a top bar with the mark, and four tabs at the bottom.

export const TOPBAR_H = 56;

/** app/public/favicon.svg, drawn from the theme's colours. */
function Mark() {
  const { c } = useTheme();
  return (
    <Svg width={32} height={32} viewBox="0 0 120 120">
      <Defs><ClipPath id="mark"><Rect width="120" height="120" rx="28" /></ClipPath></Defs>
      <G clipPath="url(#mark)">
        <Rect width="120" height="120" fill={c.sun} />
        <Circle cx="82" cy="44" r="17" fill={c.paper} />
        <Path d="M0 78c16-12 34-14 52-6s38 6 68-8v56H0z" fill={c.fjordSoft} />
        <Path d="M0 92c22-8 42-6 62 0s40 4 58-4v32H0z" fill={c.fjord} />
        <Path d="M0 98c10-3 24-3 34 2v20H0z" fill={c.peach} />
        <Rect y="104" width="120" height="16" fill={c.ink} />
        <Path d="M30 104V90l9-8 9 8v14z" fill={c.cabin} />
        <Path d="M27 91l12-11 12 11" fill="none" stroke={c.ink} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <Rect x="36" y="94" width="6" height="6" rx="1" fill={c.paper} />
      </G>
    </Svg>
  );
}

export function TopBar({ here, onSettings }: { here: boolean; onSettings: () => void }) {
  const { c, s } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ height: TOPBAR_H + insets.top, paddingTop: insets.top, paddingLeft: s.space4, paddingRight: s.space2, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.sideBg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: s.space3 }}>
        <Mark />
        <Text style={{ fontFamily: font.displayBlack, fontSize: s.textLg, color: c.sideText }}>banki</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: here }} accessibilityLabel="Settings" onPress={onSettings} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: here ? c.sideActive : "transparent" }}>
        <IconSettings color={c.sideText} />
      </Pressable>
    </View>
  );
}

export type Tab = "decks" | "progress" | "import" | "backup";
const TABS = [
  { id: "decks", label: "Decks", Icon: IconDecks },
  { id: "progress", label: "Progress", Icon: IconProgress },
  { id: "import", label: "Import", Icon: IconImport },
  { id: "backup", label: "Backup", Icon: IconBackup },
] as const;

/** `dot` marks Backup while no backup holds the latest decks and cards. */
export function TabBar({ here, dot, onPress }: { /** null on a page with no tab: Settings. */ here: Tab | null; dot: boolean; onPress: (tab: Tab) => void }) {
  const { c, s, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: "row", gap: s.space2, paddingTop: s.space2, paddingHorizontal: s.space3, paddingBottom: Math.max(s.space4, s.space2 + insets.bottom), backgroundColor: c.sideBg, borderTopWidth: isDark ? 1.5 : 0, borderColor: c.line }}>
      {TABS.map(({ id, label, Icon }) => (
        <Pressable
          key={id}
          accessibilityRole="tab"
          accessibilityState={{ selected: here === id }}
          accessibilityLabel={id === "backup" && dot ? "Backup, not saved yet" : label}
          onPress={() => onPress(id)}
          style={{ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", gap: s.space1, borderRadius: s.radiusMd, backgroundColor: here === id ? c.sideActive : "transparent" }}
        >
          <View>
            <Icon color={c.sideText} />
            {id === "backup" && dot && <View style={{ position: "absolute", top: -1, right: -3, width: 9, height: 9, borderRadius: 5, backgroundColor: c.progress }} />}
          </View>
          {/* One line, never a cut word: large text grows the label only as far as its quarter of the bar holds. */}
          <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={{ fontFamily: font.uiMedium, fontSize: s.textXs, color: c.sideText }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
