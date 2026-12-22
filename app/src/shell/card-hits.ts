import { useEffect, useState } from "react";
import type { Card, Engine, FlatDeck } from "../engine";
import { matchScore } from "./commands";
import { pathLabel } from "./format";

// The search in every deck, for the command menu of the web and the search field of the phone app.

export const CARD_ROWS = 5;
/** The search waits this long after a key. */
const SEARCH_DELAY_MS = 150;

/**
 * The cards of every deck with the words of `query`. `pending`: their answer for this query is not here yet.
 * A new `version` asks again: the cards changed.
 */
export function useCardHits(engine: Engine | null, query: string, version = 0) {
  const [found, setFound] = useState<{ query: string; cards: Card[] }>({ query: "", cards: [] });
  const asked = query.trim();
  const wanted = asked.length >= 2;
  useEffect(() => {
    if (!engine || !wanted) return setFound({ query: "", cards: [] });
    const abort = new AbortController();
    const timer = setTimeout(() => {
      engine.findCards(asked, { limit: CARD_ROWS, signal: abort.signal }).then(
        (cards) => !abort.signal.aborted && setFound({ query: asked, cards }),
        (e) => console.error(e),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [engine, asked, wanted, version]);
  // The last answer stays until the next one, so the list does not blink at each key.
  return { cards: wanted ? found.cards : [], pending: wanted && found.query !== asked };
}

/** The decks that have the words of `query`, best first, as the command menu orders them. */
export function matchingDecks(decks: FlatDeck[], query: string): FlatDeck[] {
  return decks
    .map((deck) => ({ deck, score: matchScore(query, [`${deck.emoji} ${pathLabel(deck.path)}`]) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((m) => m.deck);
}
