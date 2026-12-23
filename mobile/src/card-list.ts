import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Card, CardFilter, DeckFilters } from "../../app/src/engine";
import { stale } from "../../app/src/shell/filter-words";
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

/**
 * The cards read so far, how many match in all, what each filter finds in the deck, and how many of the matches
 * "Study these" would take.
 */
export type Shown = { cards: Card[]; total: number; found: DeckFilters; these: number; needle: string };

/** The card list of one deck (app/src/shell/deck.tsx): pages of cards, searched and filtered, read again after a change. */
export function useCardList(deckId: number, query: string, filter: CardFilter, setFilter: (filter: CardFilter) => void) {
  const { engine } = useEngine();
  const needle = useDebounced(query, SEARCH_DELAY_MS);
  const filterKey = JSON.stringify(filter);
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
    const key = `${deckId}|${needle}|${filterKey}`;
    const narrowed = needle.trim() !== "" || filterKey !== "{}";
    const run = ++read.current.run;
    const limit = read.current.key === key ? Math.max(PAGE, read.current.count) : PAGE;
    void (async () => {
      // One after the other: a first search reads every card, and two at once would read them twice.
      const total = await engine.countCards(deckId, needle, filter);
      const cards = await engine.listCards(deckId, needle, { ...filter, limit });
      const found = await engine.deckFilters(deckId);
      const these = narrowed ? await engine.countThese(deckId, needle, filter) : 0;
      if (run !== read.current.run) return;
      // The last card of a filter is gone: its chip goes too, so the filter must not stay on.
      const left = stale(filter, found);
      if (left) return setFilter(left);
      read.current = { key, count: cards.length, run, more: false };
      setShown({ cards, total, found, these, needle: needle.trim() });
    })().catch((e) => console.error(e));
    // `filter` is `filterKey`, and `setFilter` only sets state.
  }, [engine, deckId, needle, filterKey, version]);

  const loadMore = async () => {
    if (!engine || !shown || read.current.more || shown.cards.length >= shown.total) return;
    const run = read.current.run;
    read.current.more = true;
    try {
      const next = await engine.listCards(deckId, needle, { after: shown.cards.at(-1)?.id, limit: PAGE, ...filter });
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
