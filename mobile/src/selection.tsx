import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { flatDecks } from "../../app/src/engine";
import { deleteAction, moveAction, pauseAction, type CardAction } from "../../app/src/shell/card-actions";
import { failedLine } from "../../app/src/shell/failed";
import { formatCount } from "../../app/src/shell/format";
import { useEngine } from "./engine-context";
import { IconClose } from "./icons";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";
import { Pill } from "./ui";

// Selecting cards on the deck screen (app/src/shell/selection.tsx), started by a long press.

const NONE: ReadonlySet<number> = new Set();

/**
 * The selected cards of the deck screen. It holds only cards that the search and the filter match: a new search
 * or filter starts with nothing selected. Android back clears it before it leaves the screen.
 */
export function useSelection(deckId: number, needle: string, paused: boolean) {
  const { engine, decks, change } = useEngine();
  const toast = useToast();
  const key = `${deckId}|${needle}|${paused}`;
  const [state, setState] = useState<{ key: string; ids: ReadonlySet<number> }>({ key, ids: NONE });
  const ids = state.key === key ? state.ids : NONE;
  const active = ids.size > 0;
  const [pausedIds, setPausedIds] = useState<ReadonlySet<number>>(NONE);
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
      setState({ key, ids: new Set(await engine.cardIds(deckId, needle, { paused })) });
    } catch (e) {
      console.error(e);
    }
  };

  // After a write, a card that is gone or left the deck is not selected. The paused ones say what the Pause button does.
  useEffect(() => {
    if (!engine || !active) return;
    let live = true;
    Promise.all([engine.cardIds(deckId, needle, { paused }), engine.cardIds(deckId, needle, { paused: true })]).then(([all, inPause]) => {
      if (!live) return;
      setPausedIds(new Set(inPause));
      const here = new Set(all);
      setState((s) => ([...s.ids].every((id) => here.has(id)) ? s : { key: s.key, ids: new Set([...s.ids].filter((id) => here.has(id))) }));
    }, (e) => console.error(e));
    return () => void (live = false);
    // `needle` and `paused` are in `key`.
  }, [engine, key, active, changes]);

  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => (clear(), true));
      return () => sub.remove();
    }, [active, clear]),
  );

  const allPaused = active && [...ids].every((id) => pausedIds.has(id));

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

  return {
    ids,
    active,
    busy,
    allPaused,
    clear,
    toggle,
    selectAll,
    move: (to: number) => act(moveAction(change, flatDecks(decks), to)),
    pause: () => act(pauseAction(change, !allPaused)),
    remove: () => act(deleteAction(change)),
  };
}

/** The one quiet bar for the selected cards. It takes the place of the search and the buttons, at their height. */
export function SelectionBar({ selection, total, onMove }: { selection: ReturnType<typeof useSelection>; total: number; onMove: () => void }) {
  const { c, s } = useTheme();
  const { ids, busy, allPaused } = selection;
  const button = (label: string, onPress: () => void) => <Pill small primary={false} label={label} disabled={busy} onPress={onPress} style={{ flexGrow: 1, flexBasis: 0, paddingHorizontal: s.space2 }} />;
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
      <View style={{ flexDirection: "row", gap: s.space3 }}>
        {button("Move", onMove)}
        {button(allPaused ? "Unpause" : "Pause", () => void selection.pause())}
        {button("Delete", () => void selection.remove())}
      </View>
    </View>
  );
}
