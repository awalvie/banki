import { useRouter } from "expo-router";
import { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { DeckNode } from "../../app/src/engine";
import { Scene } from "../src/scene";
import { useEngine } from "../src/engine-context";
import { sampleDeck } from "../src/engine";
import { font, useTheme } from "../src/theme";
import { Pill } from "../src/ui";

// Copy is from docs/design/content.md and the web Decks screen.
function Row({ deck, depth }: { deck: DeckNode; depth: number }) {
  const { c, s } = useTheme();
  const router = useRouter();
  const go = () => router.push({ pathname: "/review", params: { deck: String(deck.id) } });
  return (
    <>
      <Pressable onPress={go} style={{ marginLeft: depth * s.space6, flexDirection: "row", alignItems: "center", gap: s.space3, backgroundColor: c.surface, borderRadius: s.radiusMd, padding: s.space4, borderWidth: c.line.startsWith("rgba") ? 1 : 0, borderColor: c.line }}>
        <Text style={{ fontSize: 28 }}>{deck.emoji}</Text>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: font.display, fontSize: s.textLg, color: c.text }} numberOfLines={1}>{deck.name}</Text>
          <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMutedStrong }}>
            {deck.due > 0 ? <Text style={{ fontFamily: font.uiBold, color: c.text }}>{deck.due} due</Text> : "Nothing due"}
            {deck.new > 0 ? `  ·  ${deck.new} new` : ""}
          </Text>
        </View>
        <View accessibilityLabel={`Study ${deck.name}`} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
          <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M8 5.5v13l11-6.5z" fill={c.onAccent} /></Svg>
        </View>
      </Pressable>
      {deck.children.map((d) => <Row key={d.id} deck={d} depth={depth + 1} />)}
    </>
  );
}

export default function Decks() {
  const { c, s } = useTheme();
  const { engine, decks, error, refresh } = useEngine();
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();
  const dueToday = decks.reduce((n, d) => n + d.due, 0);

  const importSample = async () => {
    if (!engine || busy) return;
    setBusy(true);
    try {
      await engine.importApkg(await sampleDeck());
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: s.space12 }}>
        <View>
          <Scene cover={decks[0]?.cover ?? "sun"} height={insets.top + 170} />
          <View style={{ position: "absolute", left: s.space6, bottom: 96 }}>
            <Text style={{ fontFamily: font.displayBlack, fontSize: s.text2xl, color: c.text }}>Decks</Text>
            {decks.length > 0 && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{dueToday > 0 ? `${dueToday} cards due today` : "Nothing due today."}</Text>}
          </View>
        </View>
        <View style={{ padding: s.space4, gap: s.space3 }}>
          {error && <Text style={{ fontFamily: font.display, fontSize: s.textXl, color: c.text }}>banki couldn't open your decks.</Text>}
          {engine && decks.length === 0 && (
            <View style={{ gap: s.space3, paddingTop: s.space6 }}>
              <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>No decks yet.</Text>
              <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>Bring your Anki decks over, progress and all.</Text>
              <Pill label={busy ? "Importing…" : "Import from Anki"} onPress={importSample} />
            </View>
          )}
          {decks.map((d) => <Row key={d.id} deck={d} depth={0} />)}
        </View>
      </ScrollView>
    </View>
  );
}
