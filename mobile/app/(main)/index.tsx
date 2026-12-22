import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { flatDecks, type DeckNode } from "../../../app/src/engine";
import { todayLine } from "../../../app/src/shell/format";
import { BandLine, BandTitle } from "../../src/band-text";
import { CardEditor } from "../../src/card-editor";
import { NewDeckSheet } from "../../src/deck-menu";
import { useEngine } from "../../src/engine-context";
import { IconChevron, IconPlay, IconPlus } from "../../src/icons";
import { RestoreConfirm, RestoreErrorLines, useRestore } from "../../src/restore";
import { Band } from "../../src/scene";
import { SearchField, SearchResults } from "../../src/search";
import { Sheet } from "../../src/sheet";
import { TOPBAR_H } from "../../src/shell";
import { font, useTheme } from "../../src/theme";
import { Pill } from "../../src/ui";

// Copy is from docs/design/content.md and the web Decks screen.
type RowProps = { deck: DeckNode; depth: number; closed: Set<number>; toggle: (id: number) => void };

/** A row opens its deck. The play button studies it. A parent has a chevron for its sub-decks. */
function Row({ deck, depth, closed, toggle }: RowProps) {
  const { c, s, isDark } = useTheme();
  const router = useRouter();
  const open = !closed.has(deck.id);
  const quiet = deck.due === 0 && deck.new === 0;
  const sub = depth > 0;
  const counts = { fontFamily: font.uiBold, fontSize: s.textSm, color: c.textMutedStrong, lineHeight: 28 } as const;
  const ring = { borderWidth: isDark ? 1.5 : 0, borderColor: c.line } as const;
  const round = { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" } as const;
  const control = isDark ? "transparent" : sub ? c.bgSunk : c.bg;
  return (
    <>
      <View style={{ marginLeft: depth * s.space6, marginTop: sub ? -s.space1 : 0, flexDirection: "row", alignItems: "center", gap: s.space2, paddingRight: s.space4, backgroundColor: sub ? c.rowSub : c.bgSunk, borderRadius: s.radiusMd }}>
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/deck/[id]", params: { id: String(deck.id) } })} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 72, paddingVertical: s.space3, paddingLeft: s.space4 }}>
          <View style={{ width: 44, height: 44, borderRadius: s.radiusSm, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
            <Text style={{ fontSize: 22 }}>{deck.emoji}</Text>
          </View>
          <View style={{ flex: 1, gap: s.space1 }}>
            <Text numberOfLines={1} style={{ fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{deck.name}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: s.space2 }}>
              {deck.due > 0 ? (
                <Text style={{ fontFamily: font.displayBlack, fontSize: s.textSm, color: c.onAccent, backgroundColor: c.accent, borderRadius: s.radiusPill, overflow: "hidden", paddingHorizontal: s.space3, paddingVertical: s.space1 }}>{deck.due} due</Text>
              ) : (
                deck.new === 0 && <Text style={counts}>Nothing due</Text>
              )}
              {deck.due > 0 && deck.new > 0 && <Text style={counts}>·</Text>}
              {deck.new > 0 && <Text style={counts}>{deck.new} new</Text>}
              {!open && deck.children.length > 0 && (
                <Text numberOfLines={1} style={[counts, { flexShrink: 1 }]}>· {deck.children.length} sub-deck{deck.children.length === 1 ? "" : "s"}</Text>
              )}
            </View>
          </View>
        </Pressable>
        {deck.children.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Sub-decks of ${deck.name}`} onPress={() => toggle(deck.id)} style={[round, ring, { backgroundColor: control }]}>
            <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}><IconChevron color={c.textMutedStrong} /></View>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={`Study ${deck.name}`} onPress={() => router.push({ pathname: "/review", params: { deck: String(deck.id) } })} style={[round, quiet ? [ring, { backgroundColor: control }] : { backgroundColor: c.accent }]}>
          <IconPlay color={quiet ? c.text : c.onAccent} />
        </Pressable>
      </View>
      {open && deck.children.map((d) => <Row key={d.id} deck={d} depth={depth + 1} closed={closed} toggle={toggle} />)}
    </>
  );
}

export default function Decks() {
  const { c, s } = useTheme();
  const router = useRouter();
  const { status, decks, refresh } = useEngine();
  const restore = useRestore(() => undefined);
  const [closed, setClosed] = useState(new Set<number>());
  const [naming, setNaming] = useState(false);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  /** The card of a search result, open in the editor. */
  const [editing, setEditing] = useState<number | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // Where the search field is, so it can go to the top while you type.
  const searchAt = useRef(0);
  // Ratings and a new day change the counts. Read them again when the screen comes back.
  useFocusEffect(useCallback(() => void refresh(), [refresh]));
  const toggle = (id: number) =>
    setClosed((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const due = decks.reduce((n, d) => n + d.due, 0);
  const fresh = decks.reduce((n, d) => n + d.new, 0);
  const openDeck = (id: number) => router.push({ pathname: "/deck/[id]", params: { id: String(id) } });
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const heading = { fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text } as const;

  return (
    <>
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top + TOPBAR_H} style={{ flex: 1 }}>
    <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: s.space8 }} keyboardShouldPersistTaps="handled">
      <Band cover="sun">
        <BandTitle>Decks</BandTitle>
        {decks.length > 0 && <BandLine>{todayLine(due, fresh)}</BandLine>}
      </Band>
      {/* At least a screen tall while you search, so the field can always go to the top. */}
      <View onLayout={(e) => (searchAt.current = e.nativeEvent.layout.y)} style={{ paddingTop: s.space6, paddingHorizontal: s.space4, gap: s.space3, minHeight: searching ? height : undefined }}>
        {decks.length > 0 && <SearchField label="Find a card or a deck" value={query} onChange={setQuery} onFocus={() => scroll.current?.scrollTo({ y: searchAt.current, animated: false })} />}
        {status === "error" && (
          <>
            <Text style={heading}>banki couldn't open your decks.</Text>
            <RestoreErrorLines error={restore.error} />
            <Pill label="Restore from backup" disabled={restore.busy} onPress={() => void restore.pick()} />
            <Sheet open={restore.picked !== null} title="Restore from backup?" onClose={restore.clear}>
              <RestoreConfirm restore={restore} />
            </Sheet>
          </>
        )}
        {status === "ready" && decks.length === 0 && (
          <>
            <Text style={heading}>No decks yet.</Text>
            <Text style={{ fontFamily: font.ui, fontSize: s.textMd, color: c.textMuted }}>Bring your Anki decks over, progress and all.</Text>
            <Pill label="Import from Anki" style={{ marginTop: s.space3 }} onPress={() => router.push("/import")} />
            <Pill primary={false} label="Start a new deck" onPress={() => setNaming(true)} />
          </>
        )}
        {searching && <SearchResults query={query} decks={flatDecks(decks)} onDeck={openDeck} onCard={setEditing} />}
        {!searching && decks.map((d) => <Row key={d.id} deck={d} depth={0} closed={closed} toggle={toggle} />)}
        {!searching && decks.length > 0 && (
          <Pressable accessibilityRole="button" onPress={() => setNaming(true)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: s.space2, minHeight: s.controlH, borderRadius: s.radiusMd, borderWidth: 2, borderStyle: "dashed", borderColor: c.textMuted, opacity: pressed ? 0.7 : 1 })}>
            <IconPlus color={c.text} />
            <Text style={{ fontFamily: font.display, fontSize: s.textMd, color: c.text }}>New deck</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
    {editing !== null && <CardEditor key={editing} cardId={editing} onClose={() => setEditing(null)} />}
    {/* Outside the ScrollView: it would take the first press in the sheet to close the keyboard. Gone while closed, so the field starts empty. */}
    {naming && <NewDeckSheet open onClose={() => setNaming(false)} onMade={openDeck} />}
    </>
  );
}
