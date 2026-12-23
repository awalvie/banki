import type { Engine, FlatDeck, DeckNode } from "../engine";
import { cardCount, deckLabel } from "./format";

// What moving, pausing and deleting cards, and changing the deck tree, do and say. The web and the phone app share it.

/** `change` of the engine context: runs one write and reads the decks again. */
export type Change = <T>(run: (engine: Engine) => Promise<T>) => Promise<T>;

/** What a done action says, and how to take it back. */
export type Acted = { text: string; undo?: () => Promise<unknown> };

/** One write on cards, with the lines for when it or its Undo fails. */
export type CardAction = { run: (cards: number[]) => Promise<Acted>; failed: string; undoFailed: string };

/** The toast after cards move: `3 cards moved to Verb.` `count` is the cards that were in another deck. */
export function movedText(decks: FlatDeck[], deckId: number, count: number): string {
  const deck = decks.find((d) => d.id === deckId);
  const name = deck ? deckLabel(decks, deck) : "that deck";
  if (count === 0) return `Already in ${name}.`;
  return `${count === 1 ? "Card" : cardCount(count)} moved to ${name}.`;
}

export const moveAction = (change: Change, decks: FlatDeck[], to: number): CardAction => ({
  async run(cards) {
    const moved = await change((e) => e.moveCards(cards, to));
    return { text: movedText(decks, to, moved.ids.length), undo: moved.ids.length > 0 ? () => change(() => moved.undo()) : undefined };
  },
  failed: "banki couldn't move the cards.",
  undoFailed: "banki couldn't move the cards back.",
});

/** `to`: pause them, or unpause them. */
export const pauseAction = (change: Change, to: boolean): CardAction => ({
  async run(cards) {
    const changed = await change((e) => e.setPaused(cards, to));
    return { text: `${cardCount(changed.length)} ${to ? "paused" : "unpaused"}.`, undo: () => change((e) => e.setPaused(changed, !to)) };
  },
  failed: `banki couldn't ${to ? "pause" : "unpause"} the cards.`,
  undoFailed: `banki couldn't ${to ? "unpause" : "pause"} the cards.`,
});

export const deleteAction = (change: Change): CardAction => ({
  async run(cards) {
    const gone = await change((e) => e.deleteCards(cards));
    return { text: `${cardCount(gone.count)} deleted.`, undo: () => change(() => gone.undo()) };
  },
  failed: "banki couldn't delete the cards.",
  undoFailed: "banki couldn't bring the cards back.",
});

export const START_AGAIN_FAILED = "banki couldn't start the card again.";

/** The toast after Start again, for `count` cards that changed. */
export const startAgainText = (count: number) => (count === 0 ? "Those cards are new already." : `${cardCount(count)} ${count === 1 ? "starts" : "start"} again.`);

export const startAgainAction = (change: Change): CardAction => ({
  async run(cards) {
    const done = await change((e) => e.startAgain(cards));
    return { text: startAgainText(done.count), undo: done.count > 0 ? () => change(() => done.undo()) : undefined };
  },
  failed: START_AGAIN_FAILED,
  undoFailed: "banki couldn't put the cards back.",
});

/** The decks that `deck` can go into: not itself, not below it, and not where it is now. */
export function deckPlaces(decks: FlatDeck[], deck: DeckNode): FlatDeck[] {
  const below = (d: DeckNode): number[] => [d.id, ...d.children.flatMap(below)];
  const inside = new Set(below(deck));
  return decks.filter((d) => !inside.has(d.id) && d.id !== deck.parentId);
}

/** The toast after a deck moves. `to`: null for the top. `name` is what the deck is called now. */
export function movedDeckText(decks: FlatDeck[], deck: DeckNode, to: FlatDeck | null, name: string): string {
  const was = deckLabel(decks, decks.find((d) => d.id === deck.id) ?? { ...deck, path: deck.name });
  const as = name === deck.name ? "" : ` as ${name}`;
  return `Moved ${was} to ${to ? deckLabel(decks, to) : "the top"}${as}.`;
}

export const madeSubDeckText = (name: string, parent: string) => `Made ${name} in ${parent}.`;
