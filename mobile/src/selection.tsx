import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { flatDecks, type CardFilter } from "../../app/src/engine";
import { deleteAction, moveAction, pauseAction, startAgainAction, type CardAction } from "../../app/src/shell/card-actions";
import { failedLine } from "../../app/src/shell/failed";
import { formatCount } from "../../app/src/shell/format";
import { starredText, STAR_FAILED, taggedText, TAGS_FAILED } from "../../app/src/shell/organise-words";
import { useEngine } from "./engine-context";
import { IconClose } from "./icons";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { Quiet } from "./ui";

// Selecting cards on the deck screen (app/src/shell/selection.tsx), started by a long press.

const NONE: ReadonlySet<number> = new Set();

/**
 * The selected cards of the deck screen. It holds only cards that the search and the filter match: a new search
 * or filter starts with nothing selected. Android back clears it before it leaves the screen.
 */
export function useSelection(deckId: number, needle: string, filter: CardFilter) {
  const { engine, decks, change } = useEngine();
  const toast = useToast();
  const key = `${deckId}|${needle}|${JSON.stringify(filter)}`;
  const [state, setState] = useState<{ key: string; ids: ReadonlySet<number> }>({ key, ids: NONE });
  const ids = state.key === key ? state.ids : NONE;
  const active = ids.size > 0;
  const [pausedIds, setPausedIds] = useState<ReadonlySet<number>>(NONE);
  const [starredIds, setStarredIds] = useState<ReadonlySet<number>>(NONE);
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState(0);
  useEffect(() => engine?.onContentChange(() => setChanges((n) => n + 1)), [engine]);

  const clear = useCallback(() => setState({ key, ids: NONE }), [key]);
  const toggle = useCallback(
    (id: number) =>
      setState((now) => {
        const next = new Set(now.key === key ? now.ids : NONE);
        if (!next.delete(id)) next.add(id);
        return { key, ids: next };
      }),
    [key],
  );
  /** Every card that the search and the filter match, not only the ones read so far. */
  const selectAll = async () => {
    if (!engine) return;
    try {
      setState({ key, ids: new Set(await engine.cardIds(deckId, needle, filter)) });
    } catch (e) {
      console.error(e);
    }
  };

  // After a write, a card that is gone or left the deck is not selected. The paused and starred ones say what the Pause and Star buttons do.
  useEffect(() => {
    if (!engine || !active) return;
    let live = true;
    Promise.all([engine.cardIds(deckId, needle, filter), engine.cardIds(deckId, needle, { paused: true }), engine.cardIds(deckId, needle, { starred: true })]).then(([all, inPause, starred]) => {
      if (!live) return;
      setPausedIds(new Set(inPause));
      setStarredIds(new Set(starred));
      const here = new Set(all);
      setState((s) => ([...s.ids].every((id) => here.has(id)) ? s : { key: s.key, ids: new Set([...s.ids].filter((id) => here.has(id))) }));
    }, (e) => console.error(e));
    return () => void (live = false);
    // `needle` and `filter` are in `key`.
  }, [engine, key, active, changes]);

  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => (clear(), true));
      return () => sub.remove();
    }, [active, clear]),
  );

  const allPaused = active && [...ids].every((id) => pausedIds.has(id));
  const allStarred = active && [...ids].every((id) => starredIds.has(id));

  /** One write on the selected cards, then a toast with Undo, and nothing is selected. */
  const act = async ({ run, failed, undoFailed }: CardAction) => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const { text, undo } = await run([...ids]);
      clear();
      toast(text, undo && {
        label: "Undo",
        onPress: () => void undo().catch((e) => {
          console.error(e);
          toast(failedLine(e, undoFailed));
        }),
      });
    } catch (e) {
      console.error(e);
      toast(failedLine(e, failed));
    }
    setBusy(false);
  };

  const star = () => {
    const to = !allStarred;
    return act({
      async run(cards) {
        const done = await change((e) => e.setStarred(cards, to));
        return { text: starredText(done.ids.length, to), undo: done.ids.length > 0 ? () => change(() => done.undo()) : undefined };
      },
      failed: STAR_FAILED,
      undoFailed: STAR_FAILED,
    });
  };

  const tag = (tags: { add?: string[]; remove?: string[] }) =>
    act({
      async run(cards) {
        const done = await change((e) => e.changeTags(cards, tags));
        return { text: taggedText(done.count, !!tags.add), undo: done.count > 0 ? () => change(() => done.undo()) : undefined };
      },
      failed: TAGS_FAILED,
      undoFailed: TAGS_FAILED,
    });

  return {
    ids,
    active,
    busy,
    allPaused,
    allStarred,
    star,
    tag,
    restart: () => act(startAgainAction(change)),
    clear,
    toggle,
    selectAll,
    move: (to: number) => act(moveAction(change, flatDecks(decks), to)),
    pause: () => act(pauseAction(change, !allPaused)),
    remove: () => act(deleteAction(change)),
  };
}

/** The one quiet bar for the selected cards. It takes the place of the search and the buttons. */
export function SelectionBar({ selection, total, onMove, onTags }: { selection: ReturnType<typeof useSelection>; total: number; onMove: () => void; onTags: () => void }) {
  const { c, s } = useTheme();
  const { ids, busy, allPaused, allStarred } = selection;
  // Three to a row, as on the web at phone width.
  const button = (label: string, onPress: () => void, danger = false) => <Quiet danger={danger} label={label} disabled={busy} onPress={onPress} style={{ flexGrow: 1, flexBasis: "28%" }} />;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Selected cards" style={{ gap: s.space3 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: s.space3, minHeight: 52 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Clear selection" onPress={selection.clear} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.bgSunk }}>
          <IconClose color={c.text} />
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontFamily: font.display, fontSize: s.textMd, color: c.text }}>{formatCount(ids.size)} selected</Text>
        {ids.size < total && (
          <Pressable accessibilityRole="button" onPress={() => void selection.selectAll()} style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={{ fontFamily: font.uiBold, fontSize: s.textSm, color: c.text, textDecorationLine: "underline" }}>Select all {formatCount(total)}</Text>
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space3 }}>
        {button(allStarred ? "Unstar" : "Star", () => void selection.star())}
        {button("Tags", onTags)}
        {button("Move", onMove)}
        {button(allPaused ? "Unpause" : "Pause", () => void selection.pause())}
        {button("Start again", () => void selection.restart())}
        {button("Delete", () => void selection.remove(), true)}
      </View>
    </View>
  );
}
