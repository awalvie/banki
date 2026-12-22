import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Pressable, Text, TextInput, View } from "react-native";
import type { Card, FlatDeck } from "../../app/src/engine";
import { matchingDecks, useCardHits } from "../../app/src/shell/card-hits";
import { backPreview, deckLabel } from "../../app/src/shell/format";
import { previewText } from "./card-text";
import { DeckRow } from "./deck-picker";
import { useEngine } from "./engine-context";
import { IconClose, IconSearch } from "./icons";
import { font, useTheme } from "./theme";

// The search in every deck: what Ctrl+K does on the web (app/src/shell/command-menu.tsx), as a field on Decks.

export function SearchField({ label, value, onChange, onFocus }: { label: string; value: string; onChange: (value: string) => void; onFocus?: () => void }) {
  const { c, s } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // `clear` too: with only a new value the keyboard can bring the old words back at the next key.
  const clear = useCallback(() => {
    input.current?.clear();
    onChange("");
  }, [onChange]);
  // Back empties the field before it leaves the screen.
  useFocusEffect(
    useCallback(() => {
      if (value === "") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => (clear(), true));
      return () => sub.remove();
    }, [value, clear]),
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 48, paddingLeft: s.space4, paddingRight: s.space1, borderRadius: s.radiusMd, backgroundColor: c.bgSunk }}>
      <IconSearch color={c.textMuted} />
      <TextInput
        ref={input}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={c.textMuted}
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        cursorColor={c.accent}
        style={{ flex: 1, minHeight: 48, padding: 0, fontFamily: font.ui, fontSize: s.textMd, color: c.text }}
      />
      {value !== "" && (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={clear} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <IconClose color={c.textMutedStrong} />
        </Pressable>
      )}
    </View>
  );
}

/** The decks and cards that have the words of `query`. */
export function SearchResults({ query, decks, onDeck, onCard }: { query: string; decks: FlatDeck[]; onDeck: (id: number) => void; onCard: (id: number) => void }) {
  const { c, s } = useTheme();
  const { engine } = useEngine();
  const [version, setVersion] = useState(0);
  useEffect(() => engine?.onContentChange(() => setVersion((v) => v + 1)), [engine]);
  const { cards, pending } = useCardHits(engine, query, version);
  const found = matchingDecks(decks, query);
  const heading = (text: string) => <Text accessibilityRole="header" style={{ fontFamily: font.display, fontSize: s.textSm, color: c.textMutedStrong, marginTop: s.space3 }}>{text}</Text>;
  const row = (card: Card) => {
    const front = previewText(card.front, 80);
    const back = backPreview(previewText(card.front, 200), previewText(card.back, 200));
    const deck = decks.find((d) => d.id === card.deckId);
    const name = deck ? deckLabel(decks, deck) : "";
    return (
      <Pressable key={card.id} accessibilityRole="button" accessibilityLabel={[front, back, name].filter(Boolean).join(", ")} onPress={() => onCard(card.id)} style={({ pressed }) => ({ padding: s.space4, gap: s.space1, borderRadius: s.radiusMd, backgroundColor: c.bgSunk, opacity: pressed ? 0.75 : 1 })}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: s.space3 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{front}</Text>
          <Text numberOfLines={1} style={{ maxWidth: "45%", fontFamily: font.ui, fontSize: s.textXs, color: c.textMutedStrong }}>{name}</Text>
        </View>
        <Text numberOfLines={1} style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{back}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ gap: s.space3 }}>
      {found.length > 0 && (
        <View>
          {heading("Go to a deck")}
          {found.map((d) => <DeckRow key={d.id} emoji={d.emoji} path={d.path} onPress={() => onDeck(d.id)} />)}
        </View>
      )}
      {cards.length > 0 && (
        <>
          {heading("Cards")}
          {cards.map(row)}
        </>
      )}
      {!pending && found.length === 0 && cards.length === 0 && <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>Nothing found.</Text>}
    </View>
  );
}
