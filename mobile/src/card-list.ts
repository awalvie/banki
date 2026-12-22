import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Card } from "../../app/src/engine";
import { useEngine } from "./engine-context";

/** Cards read at a time. More come when you scroll to the end. */
const PAGE = 100;
const SEARCH_DELAY_MS = 150;

/** The value, once it has stopped changing for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [later, setLater] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLater(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return later;
}

/** The cards read so far, how many match in all, and how many of the deck are paused. */
export type Shown = { cards: Card[]; total: number; paused: number; needle: string };

/** The card list of one deck (app/src/shell/deck.tsx): pages of cards, searched and filtered, read again after a change. */
export function useCardList(deckId: number, query: string, onlyPaused: boolean, noPaused: () => void) {
  const { engine } = useEngine();
  const needle = useDebounced(query, SEARCH_DELAY_MS);
  const [shown, setShown] = useState<Shown | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // What the list holds now, so a change does not throw away the pages you scrolled to.
  const read = useRef({ key: "", count: 0, run: 0, more: false });

  useEffect(() => engine?.onContentChange(reload), [engine, reload]);
  // A review changes when cards are next due.
  useFocusEffect(reload);

  useEffect(() => {
    if (!engine) return;
    const key = `${deckId}|${needle}|${onlyPaused}`;
    const run = ++read.current.run;
    const limit = read.current.key === key ? Math.max(PAGE, read.current.count) : PAGE;
    const filter = { paused: onlyPaused };
    void (async () => {
      // One after the other: a first search reads every card, and two at once would read them twice.
      const total = await engine.countCards(deckId, needle, filter);
      const cards = await engine.listCards(deckId, needle, { ...filter, limit });
      const paused = await engine.countCards(deckId, "", { paused: true });
      if (run !== read.current.run) return;
      // The last paused card is gone: the chip goes too, so the filter must not stay on.
      if (onlyPaused && paused === 0) return noPaused();
      read.current = { key, count: cards.length, run, more: false };
      setShown({ cards, total, paused, needle: needle.trim() });
    })().catch((e) => console.error(e));
    // `noPaused` only sets state.
  }, [engine, deckId, needle, onlyPaused, version]);

  const loadMore = async () => {
    if (!engine || !shown || read.current.more || shown.cards.length >= shown.total) return;
    const run = read.current.run;
    read.current.more = true;
    try {
      const next = await engine.listCards(deckId, needle, { after: shown.cards.at(-1)?.id, limit: PAGE, paused: onlyPaused });
      if (run !== read.current.run) return;
      read.current.count += next.length;
      setShown({ ...shown, cards: [...shown.cards, ...next] });
    } catch (e) {
      console.error(e);
    } finally {
      read.current.more = false;
    }
  };

  return { shown, loadMore: () => void loadMore() };
}
