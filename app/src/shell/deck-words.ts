import type { CoverId, DeckNode, EmojiId } from "../engine";

// The words and the menu of a deck that the web and the phone both use.

/** Names of the built-in pictures. A screen reader says them. */
export const COVER_LABEL: Record<CoverId, string> = { sun: "Sun", mist: "Mist", peach: "Peach" };
export const EMOJI_LABEL: Record<EmojiId, string> = {
  "🇳🇴": "Norway", "🌍": "World", "🐹": "Hamster", "📚": "Books", "🧠": "Brain", "🎸": "Guitar", "🍜": "Noodles", "🔭": "Telescope",
};

export type DeckDialog = "rename" | "cover" | "perDay" | "study" | "subDeck" | "move" | "delete";
export type DeckMenuItem = { id: DeckDialog | "export"; label: string; danger?: boolean };

/** The deck menu, in groups. */
export const DECK_MENU: DeckMenuItem[][] = [
  [
    { id: "subDeck", label: "New sub-deck" },
    { id: "move", label: "Move deck" },
  ],
  [
    { id: "rename", label: "Rename" },
    { id: "cover", label: "Change cover" },
    { id: "perDay", label: "New cards a day" },
    { id: "study", label: "Type and read aloud" },
    { id: "export", label: "Export to Anki" },
  ],
  [{ id: "delete", label: "Delete deck", danger: true }],
];

/** What goes with a deck that is deleted, or "" when nothing does. */
export const deleteDeckLine = (deck: DeckNode) => {
  const subs = deck.children.length > 0;
  if (deck.cards === 0) return subs ? "Its sub-decks go too." : "";
  return `Its ${deck.cards.toLocaleString("en")} ${deck.cards === 1 ? "card goes" : "cards go"} too${subs ? ", and its sub-decks" : ""}.`;
};
