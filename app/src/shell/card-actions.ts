import type { FlatDeck } from "../engine";
import { cardCount, deckLabel } from "./format";

/** The toast after cards move: `3 cards moved to Verb.` `count` is the cards that were in another deck. */
export function movedText(decks: FlatDeck[], deckId: number, count: number): string {
  const deck = decks.find((d) => d.id === deckId);
  const name = deck ? deckLabel(decks, deck) : "that deck";
  if (count === 0) return `Already in ${name}.`;
  return `${count === 1 ? "Card" : cardCount(count)} moved to ${name}.`;
}
