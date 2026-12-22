import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { flatDecks, type DeckNode } from "../../../../app/src/engine";
import { failedLine } from "../../../../app/src/shell/failed";
import { apkgFileName, deckLine } from "../../../../app/src/shell/format";
import { BandLine, BandTitle } from "../../../src/band-text";
import { Busy, painted } from "../../../src/busy";
import { useEngine } from "../../../src/engine-context";
import { saveFile } from "../../../src/files";
import { IconBack, IconDots } from "../../../src/icons";
import { Band } from "../../../src/scene";
import { Sheet } from "../../../src/sheet";
import { font, useTheme } from "../../../src/theme";
import { useToast } from "../../../src/toast";
import { Link, Pill } from "../../../src/ui";

/** One deck: Study, and the deck menu. The card list comes later. */
export default function Deck() {
  const { c, s } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status, engine, decks, refresh } = useEngine();
  const deck = flatDecks(decks).find((d) => d.id === Number(id));
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  useFocusEffect(useCallback(() => void refresh(), [refresh]));

  const exportDeck = async (deck: DeckNode) => {
    if (!engine || busy) return;
    setBusy(true);
    try {
      await painted();
      if (!(await saveFile(apkgFileName(deck.name), await engine.exportApkg(deck.id)))) return;
      setMenu(false);
      toast(`Exported ${deck.name}.`);
    } catch (e) {
      console.error(e);
      setMenu(false);
      toast(failedLine(e, "banki couldn't export that deck."), { label: "Try again", onPress: () => void exportDeck(deck) });
    } finally {
      setBusy(false);
    }
  };

  if (!deck) {
    return status === "ready" ? (
      <View style={{ padding: s.space4, paddingTop: s.space6, alignItems: "flex-start", gap: s.space3 }}>
        <Text style={{ fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text }}>That deck isn't here.</Text>
        <Link label="Back to decks" onPress={() => router.dismissTo("/")} />
      </View>
    ) : null;
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: s.space8 }}>
      <Band cover={deck.cover}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: s.space2 }}>
          <Pressable accessibilityRole="link" onPress={() => router.dismissTo("/")} style={{ flexDirection: "row", alignItems: "center", gap: s.space1, minHeight: 44 }}>
            <IconBack color={c.text} />
            <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.text }}>Decks</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Deck menu" onPress={() => setMenu(true)} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}>
            <IconDots color={c.text} />
          </Pressable>
        </View>
        <BandTitle>{deck.emoji}  {deck.name}</BandTitle>
        <BandLine>{deckLine(deck.cards, deck.due, deck.new)}</BandLine>
      </Band>
      <View style={{ paddingTop: s.space6, paddingHorizontal: s.space4 }}>
        <Pill label="Study" onPress={() => router.push({ pathname: "/review", params: { deck: String(deck.id) } })} />
      </View>
      <Sheet open={menu} title={deck.name} onClose={() => !busy && setMenu(false)}>
        {busy ? (
          <Busy line={`Exporting ${deck.name}…`} />
        ) : (
          <Pressable accessibilityRole="button" onPress={() => void exportDeck(deck)} style={({ pressed }) => ({ minHeight: 52, justifyContent: "center", paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed ? c.bgSunk : "transparent" })}>
            <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>Export to Anki</Text>
          </Pressable>
        )}
      </Sheet>
    </ScrollView>
  );
}
