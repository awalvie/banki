import { relatives, type FlatDeck, type Run } from "../engine";
import { deckLabel, doneLine } from "./format";

// The words and rules of Review and Done that the web and the phone app share. No DOM here.

/** How many new cards Study more adds. */
export const STUDY_MORE = 10;

export const NOT_SHOWN = "banki can't show this card type yet.";
export const CARD_GONE = "That card is gone, so nothing was brought back.";
export const FAILED = {
  start: "banki couldn't start the review.",
  rate: "banki couldn't save that rating.",
  know: "banki couldn't save that.",
  skip: "banki couldn't skip that card.",
  undo: "banki couldn't take that back.",
  read: "banki couldn't read the card.",
} as const;

export const DONE_AFTER = "is done for today.";

/** What Done for today says and offers after a run of `deck`. `nextDue` is the line of the next review, or null. `picked`: after "Study these". */
export function doneView(decks: FlatDeck[], deck: FlatDeck, summary: ReturnType<Run["summary"]>, nextDue: string | null, picked = false, /** Reviews of tomorrow that can be done now (`countAhead`). */ ahead = 0) {
  const { cards, ms, skipped } = summary;
  // Only Skips, no rating: nothing was reviewed, so there is nothing to boast about or to add more of.
  // Also a deck whose cards banki cannot show: none of them is in a run.
  const nothing = (cards === 0 && skipped > 0) || (cards === 0 && deck.cards > 0 && deck.cannotShow === deck.cards);
  // Not the deck, its parents or its sub-decks: their due counts hold the deck's own.
  const related = relatives(decks, deck.id);
  const other = decks.find((d) => d.id !== deck.id && !related.has(d.id) && (d.due > 0 || d.new > 0));
  const name = deckLabel(decks, deck);
  const more = !nothing && !picked && deck.newAvailable > 0;
  return {
    nothing,
    name,
    title: nothing ? "Nothing to review here." : picked ? "That's all of them." : `${name} ${DONE_AFTER}`,
    // The next due card of the whole deck says nothing about the picked ones.
    line: [cards > 0 && doneLine(cards, ms), !nothing && !picked && nextDue].filter(Boolean).join(" "),
    other: picked ? undefined : other,
    otherName: other ? deckLabel(decks, other) : "",
    more,
    // Three buttons at most: Back to decks, and the two that are for other cards.
    ahead: !nothing && !picked && ahead > 0 && !(other && more) ? `Review tomorrow's ${ahead === 1 ? "card" : "cards"}` : null,
  };
}
