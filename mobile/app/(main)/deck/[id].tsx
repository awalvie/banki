import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { memo, useCallback, useRef, useState } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { flatDecks, type Card, type CardFilter } from "../../../../app/src/engine";
import { failedLine } from "../../../../app/src/shell/failed";
import { cardCount, cardTag, deckLine, formatCount, rowBack, rowFront } from "../../../../app/src/shell/format";
import { BandLine, BandTitle } from "../../../src/band-text";
import { CardEditor } from "../../../src/card-editor";
import { useCardList } from "../../../src/card-list";
import { previewText } from "../../../src/card-text";
import { FilterChips } from "../../../src/filters";
import { DeckMenu } from "../../../src/deck-menu";
import { MoveSheet } from "../../../src/deck-picker";
import { useEngine } from "../../../src/engine-context";
import { useHoldHint } from "../../../src/hints";
import { IconBack, IconCheck, IconDots, IconStar } from "../../../src/icons";
import { SearchField } from "../../../src/search";
import { SelectionBar, useSelection } from "../../../src/selection";
import { Band } from "../../../src/scene";
import { TOPBAR_H } from "../../../src/shell";
import { TagsSheet } from "../../../src/tags-sheet";
import { font, useTheme } from "../../../src/theme";
import { useToast } from "../../../src/toast";
import { Link, Pill } from "../../../src/ui";

/** One card: the front, the back, and when it comes next unless it is new. A long press starts a selection. */
const CardRow = memo(function CardRow({ card, selecting, selected, onPress, onHold }: { card: Card; selecting: boolean; selected: boolean; onPress: (id: number) => void; onHold: (id: number) => void }) {
  const { c, s } = useTheme();
  const front = rowFront(card, previewText(card.front, 80));
  const back = rowBack(card, previewText(card.front, 200), previewText(card.back, 200));
  const tag = cardTag(card, Date.now());
  return (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityState={selecting ? { checked: selected } : undefined}
      accessibilityLabel={[front, card.starred && "Starred", back, tag].filter(Boolean).join(", ")}
      accessibilityActions={[{ name: "longpress", label: "Select" }]}
      onAccessibilityAction={() => onHold(card.id)}
      onPress={() => onPress(card.id)}
      onLongPress={() => onHold(card.id)}
      // The ring is always there, clear until the card is selected, so nothing moves.
      style={({ pressed }) => ({ marginHorizontal: s.space4, marginTop: s.space3, padding: s.space4 - 2, borderWidth: 2, borderColor: selected ? c.accent : "transparent", gap: s.space1, borderRadius: s.radiusMd, backgroundColor: c.bgSunk, opacity: pressed ? 0.75 : 1 })}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: s.space3 }}>
        <View style={{ flex: 1, flexDirection: "row", gap: s.space2 }}>
          <Text style={{ flexShrink: 1, fontFamily: font.display, fontSize: s.textLg, color: c.text }}>{front}</Text>
          {card.starred && <IconStar color={c.text} fill={c.progress} />}
        </View>
        {tag && <Text style={{ fontFamily: font.ui, fontSize: s.textXs, color: c.textMutedStrong }}>{tag}</Text>}
      </View>
      <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted }}>{back}</Text>
      {selected && (
        <View style={{ position: "absolute", top: -s.space2, right: -s.space2, width: s.space6, height: s.space6, borderRadius: s.space2, alignItems: "center", justifyContent: "center", backgroundColor: c.accent }}>
          <IconCheck color={c.onAccent} />
        </View>
      )}
    </Pressable>
  );
});

/** One deck: its cards, with search, Add card, Study and the deck menu (app/src/shell/deck.tsx on a phone). */
export default function Deck() {
  const { c, s } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const deckId = Number(id);
  const { status, decks, refresh, change } = useEngine();
  const deck = flatDecks(decks).find((d) => d.id === deckId);
  const [menu, setMenu] = useState(false);
  /** The card in the editor, or "new". */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CardFilter>({});
  const filterKey = JSON.stringify(filter);
  const { shown, loadMore } = useCardList(deckId, query, filter, setFilter);
  const list = useRef<FlatList<Card>>(null);
  // Where the search box is in the list, so it can go to the top while you type.
  const searchAt = useRef(0);
  useFocusEffect(useCallback(() => void refresh(), [refresh]));
  const selection = useSelection(deckId, shown?.needle ?? "", filter);
  const { active, toggle } = selection;
  const [moving, setMoving] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [hint, hintDone] = useHoldHint();
  // Scrolled past the toolbar: the selection bar stays at the top.
  const [past, setPast] = useState(false);
  const press = useCallback((cardId: number) => (active ? toggle(cardId) : setEditing(cardId)), [active, toggle]);
  const hold = useCallback(
    (cardId: number) => {
      Keyboard.dismiss();
      hintDone();
      toggle(cardId);
    },
    [toggle, hintDone],
  );

  const unpauseAll = async () => {
    try {
      const ids = await change((e) => e.unpauseAll(deckId));
      toast(`${cardCount(ids.length)} unpaused.`, {
        label: "Undo",
        onPress: () =>
          void change((e) => e.setPaused(ids, true)).catch((e) => {
            console.error(e);
            toast(failedLine(e, "banki couldn't pause the cards."));
          }),
      });
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't unpause the cards."));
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

  const heading = { fontFamily: font.displayBlack, fontSize: s.textXl, color: c.text } as const;
  const empty = deck.cards === 0;
  const head = (
    <View>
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
        <BandLine>{deckLine(deck.cards, deck.due, deck.new, deck.cannotShow)}</BandLine>
      </Band>
      {!empty && (
        <View onLayout={(e) => (searchAt.current = e.nativeEvent.layout.y)} style={{ paddingTop: s.space6, paddingHorizontal: s.space4, gap: s.space3 }}>
          {active ? (
            <SelectionBar selection={selection} total={shown?.total ?? 0} onMove={() => setMoving(true)} onTags={() => setTagging(true)} />
          ) : (
          <>
          <SearchField label="Search cards" value={query} onChange={setQuery} onFocus={() => list.current?.scrollToOffset({ offset: searchAt.current, animated: false })} />
          <View style={{ flexDirection: "row", gap: s.space3 }}>
            <Pill small primary={false} label="Add card" onPress={() => setEditing("new")} style={{ flex: 1 }} />
            <Pill small label="Study" onPress={() => router.push({ pathname: "/review", params: { deck: String(deck.id) } })} style={{ flex: 1 }} />
          </View>
          </>
          )}
          {hint && !active && query === "" && <Text style={{ fontFamily: font.ui, fontSize: s.textXs, color: c.textMutedStrong }}>Hold a card to select it.</Text>}
          {shown !== null && (shown.these > 0 || shown.found.tags.length > 0 || shown.found.starred + shown.found.forgotten + shown.found.paused > 0) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: s.space2 }}>
              <FilterChips found={shown.found} filter={filter} onChange={setFilter} />
              {filterKey === '{"paused":true}' && <Pill small primary={false} label={shown.found.paused === 1 ? "Unpause 1 card" : `Unpause all ${formatCount(shown.found.paused)}`} onPress={() => void unpauseAll()} />}
              {shown.these > 0 && !active && (
                <Pill small primary={false} label={`Study these · ${formatCount(shown.these)}`} onPress={() => router.push({ pathname: "/review", params: { deck: String(deck.id), these: JSON.stringify({ query: shown.needle, filter }) } })} style={{ flexGrow: 1 }} />
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top + TOPBAR_H} style={{ flex: 1 }}>
      <FlatList
        ref={list}
        data={empty ? [] : (shown?.cards ?? [])}
        keyExtractor={(card) => String(card.id)}
        renderItem={({ item }) => <CardRow card={item} selecting={active} selected={selection.ids.has(item.id)} onPress={press} onHold={hold} />}
        extraData={selection.ids}
        // The toolbar starts after its own top gap.
        onScroll={(e) => setPast(e.nativeEvent.contentOffset.y > searchAt.current + s.space6)}
        ListHeaderComponent={head}
        ListEmptyComponent={
          empty ? (
            <View style={{ paddingTop: s.space6, paddingHorizontal: s.space4, gap: s.space3, alignItems: "flex-start" }}>
              <Text style={heading}>No cards yet.</Text>
              <Pill label="Add card" onPress={() => setEditing("new")} />
            </View>
          ) : shown ? (
            <Text style={[heading, { padding: s.space4, paddingTop: s.space8 }]}>{shown.needle ? `No cards match ‘${shown.needle}’.` : "No cards match these filters."}</Text>
          ) : undefined
        }
        ListFooterComponent={
          shown && (shown.needle !== "" || filterKey !== "{}") && shown.total > 0 ? (
            <Text style={{ padding: s.space4, fontFamily: font.ui, fontSize: s.textXs, color: c.textMutedStrong }}>{formatCount(shown.total)} of {cardCount(deck.cards)}</Text>
          ) : undefined
        }
        contentContainerStyle={{ paddingBottom: s.space8 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={loadMore}
        onEndReachedThreshold={2}
        initialNumToRender={8}
        windowSize={7}
      />
      {active && past && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: s.space4, paddingVertical: s.space2, backgroundColor: c.bg }}>
          <SelectionBar selection={selection} total={shown?.total ?? 0} onMove={() => setMoving(true)} onTags={() => setTagging(true)} />
        </View>
      )}
      {moving && (
        <MoveSheet
          title={`Move ${cardCount(selection.ids.size)}`}
          decks={flatDecks(decks)}
          onClose={() => setMoving(false)}
          onPick={(to) => {
            setMoving(false);
            void selection.move(to.id);
          }}
        />
      )}
      {tagging && (
        <TagsSheet
          cardIds={[...selection.ids]}
          onClose={() => setTagging(false)}
          onAdd={(add) => { setTagging(false); void selection.tag({ add }); }}
          onRemove={(tag) => { setTagging(false); void selection.tag({ remove: [tag] }); }}
        />
      )}
      {menu && <DeckMenu deck={deck} onClose={() => setMenu(false)} onDeleted={() => router.dismissTo("/")} />}
      {editing === "new" && <CardEditor deckId={deckId} onClose={() => setEditing(null)} />}
      {typeof editing === "number" && <CardEditor key={editing} cardId={editing} onClose={() => setEditing(null)} />}
    </KeyboardAvoidingView>
  );
}
