import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { FlatDeck } from "../../app/src/engine";
import { pathLabel } from "../../app/src/shell/format";
import { Field } from "./field";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";

// The one list of decks to choose from, for a card and for a deck (app/src/shell/deck-picker.tsx).

/** With more decks than this, the list has a search field. */
const SEARCH_FROM = 8;

/** A deck's full name on one line. A sub-deck keeps its own name in view: the names of its parents are cut first. */
export function DeckPath({ path, size, color }: { path: string; size?: number; color?: string }) {
  const { c, s } = useTheme();
  const text = pathLabel(path);
  const cut = text.lastIndexOf(" › ");
  const look = { fontFamily: font.ui, fontSize: size ?? s.textMd, color: color ?? c.text } as const;
  return (
    <View accessible accessibilityLabel={text} style={{ flexDirection: "row", flexShrink: 1 }}>
      <Text numberOfLines={1} style={[look, { flexShrink: cut < 0 ? 1 : 1000 }]}>{cut < 0 ? text : text.slice(0, cut)}</Text>
      {cut >= 0 && <Text numberOfLines={1} style={[look, { flexShrink: 1 }]}> › {text.slice(cut + 3)}</Text>}
    </View>
  );
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A row of a list of decks: its emoji and full name. */
export function DeckRow({ emoji, path, chosen = false, label, onPress }: { emoji: string; path: string; chosen?: boolean; label?: string; onPress: () => void }) {
  const { c, s } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? pathLabel(path)} accessibilityState={{ selected: chosen }} onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 52, paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed || chosen ? c.bgSunk : "transparent" })}>
      {/* "Top level" has no emoji, and keeps its room, so the names line up. */}
      <Text style={{ fontSize: s.textLg, opacity: emoji ? 1 : 0 }}>{emoji || "📚"}</Text>
      <DeckPath path={path} />
    </Pressable>
  );
}

/** `top`: a first row that picks null: "Top level", or the words given. */
export function DeckList({ decks, top, chosen, onPick }: { decks: FlatDeck[]; top?: boolean | string; chosen?: number; onPick: (deck: FlatDeck | null) => void }) {
  const [query, setQuery] = useState("");
  const found = decks.filter((d) => plain(pathLabel(d.path)).includes(plain(query.trim())));
  const topName = typeof top === "string" ? top : "Top level";
  const showTop = !!top && plain(topName).includes(plain(query.trim()));
  return (
    <>
      {decks.length > SEARCH_FROM && <Field label="Search decks" value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" />}
      <View>
        {showTop && <DeckRow emoji="" path={topName} onPress={() => onPick(null)} />}
        {found.map((d) => <DeckRow key={d.id} emoji={d.emoji} path={d.path} chosen={d.id === chosen} onPress={() => onPick(d)} />)}
      </View>
      {found.length === 0 && !showTop && <SheetText>Nothing found.</SheetText>}
    </>
  );
}

/** Where to move cards to: one press picks. */
export function MoveSheet({ title, decks, onPick, onClose }: { title: string; decks: FlatDeck[]; onPick: (deck: FlatDeck) => void; onClose: () => void }) {
  return (
    <Sheet open title={title} onClose={onClose}>
      <DeckList decks={decks} onPick={(deck) => deck && onPick(deck)} />
    </Sheet>
  );
}

/** The "Deck" field of the card editor: the deck that is chosen. A press shows the list. */
export function DeckField({ decks, value, onPress }: { decks: FlatDeck[]; value: number; onPress: () => void }) {
  const { c, s, isDark } = useTheme();
  const deck = decks.find((d) => d.id === value);
  return (
    <View style={{ gap: s.space2 }}>
      <Text style={{ fontFamily: font.display, fontSize: s.textSm, color: c.text }}>Deck</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Deck, ${deck ? pathLabel(deck.path) : ""}`} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: s.controlH, paddingHorizontal: s.space4, borderRadius: s.radiusMd, backgroundColor: isDark ? c.bgSunk : c.bg }}>
        {deck && <Text style={{ fontSize: s.textMd }}>{deck.emoji}</Text>}
        <View style={{ flex: 1, flexDirection: "row" }}>{deck && <DeckPath path={deck.path} />}</View>
        <Svg width={16} height={16} viewBox="0 0 16 16"><Path d="M4 6l4 4 4-4" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
      </Pressable>
    </View>
  );
}
