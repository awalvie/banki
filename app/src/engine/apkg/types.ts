// `ReadCollection` and `ReadNote` use Anki's own words ("collection", "note"). They
// stay inside the reader. The rest of banki says deck and card (see GLOSSARY.md).

export type NoteTypeKind = "normal" | "cloze";

export interface ReadTemplate {
  name: string;
  front: string;
  back: string;
}

export interface ReadNoteType {
  id: number;
  name: string;
  kind: NoteTypeKind;
  fields: string[];
  templates: ReadTemplate[];
  css: string;
  /** What a later export needs to write the note type back. */
  source: {
    /** Protobuf in new files, JSON text in old files. */
    config: Uint8Array;
    /** Which stock type Anki made it from (basic, cloze, image occlusion ...). 0 if unknown. */
    originalStockKind: number;
  };
}

/** A deck in the tree. `id` is null for a parent that exists only in the name of a sub-deck. */
export interface ReadDeck {
  id: number | null;
  /** The last part of the name: `Verb` for `Norsk::Verb`. */
  name: string;
  children: ReadDeck[];
  /** New cards a day, when the file has a number that the person chose (not Anki's own default). */
  newPerDay?: number;
  /** New cards in a random order, when the person chose that. */
  newMixed?: boolean;
  /** Anki's built-in "Default" deck with no cards and no sub-decks. Import can skip it. */
  isEmptyDefault: boolean;
}

export interface ReadNote {
  id: number;
  guid: string;
  noteTypeId: number;
  fields: string[];
  tags: string[];
  /** Unix time, ms. */
  modifiedAt: number;
}

export type CardState = "new" | "learning" | "review" | "relearning";

interface CardBase {
  id: number;
  noteId: number;
  /** Which template of the note type made this card. */
  template: number;
  /** The home deck. For a card in a filtered deck, the deck it came from. */
  deckId: number;
  suspended: boolean;
  /** Days. 0 for a card that was never reviewed. */
  interval: number;
  /** SM-2 ease as a factor, 2.5 for 250%. 0 for a card that has none. */
  ease: number;
  reps: number;
  lapses: number;
  /** Colour flag, 0 (none) to 7. */
  flag: number;
  /** When Anki last changed the card, unix ms. */
  modifiedAt: number;
  /** When Anki last reviewed the card (`lrt` in its data), unix ms, if it says. */
  lastReviewedAt: number | null;
  /** The card's `data` text as Anki stores it. */
  sourceData: string;
  /** FSRS memory state, when Anki stored both values. */
  memory: { stability: number; difficulty: number } | null;
}

export type ReadCard = CardBase &
  (
    | { state: "new"; /** Place in the queue of new cards. */ position: number }
    | { state: Exclude<CardState, "new">; /** Unix time, ms. */ dueAt: number }
  );

export type ReviewKind = "learning" | "review" | "relearning" | "filtered" | "manual" | "rescheduled" | "unknown";

export interface ReadReview {
  /** Unix time of the review, ms. */
  id: number;
  cardId: number;
  /** 1 Again, 2 Hard, 3 Good, 4 Easy. 0 for a manual change. */
  rating: number;
  kind: ReviewKind;
  /** As Anki stores it: positive is days, negative is seconds. */
  interval: number;
  lastInterval: number;
  /** Anki's ease x10 (FSRS: difficulty). 0 on a reset and on a cram review: that is how Anki tells them apart. */
  factor: number;
  /** Time spent on the answer, ms. */
  timeMs: number;
}

export interface ReadCollection {
  decks: ReadDeck[];
  noteTypes: ReadNoteType[];
  notes: ReadNote[];
  cards: ReadCard[];
  reviews: ReadReview[];
  /** File name to bytes. */
  media: Map<string, Uint8Array>;
  /** Names that notes use but the file does not hold. */
  missingMedia: string[];
  /** False when no card has been studied: the file was exported without scheduling. */
  hasScheduling: boolean;
}

export interface Progress {
  step: "cards" | "media";
  done: number;
  total: number;
}
