import type { Progress } from "../apkg/types";
import type { CoverId, EmojiId } from "../engine";

/** The reader's steps, then the import's own: sorting the cards, then the one write. */
export interface ImportProgress {
  step: Progress["step"] | "planning" | "writing";
  done: number;
  total: number;
}

export interface ImportOptions {
  /**
   * Called as the import goes on. The import waits for what it returns before it goes on, and after
   * `writing` it cannot be cancelled: the caller's way to know the point of no return.
   */
  onProgress?: (progress: ImportProgress) => void | Promise<void>;
  /** Abort it to cancel. Nothing is saved. Has no effect once `writing` was reported. */
  signal?: AbortSignal;
  /**
   * What to do when a note of the file is already in banki. Not set: throw `AlreadyHere`.
   * `update`: take the note text when the file's is newer, keep the newer progress of each card, add the rest, delete nothing.
   * `keepBoth`: import the file as new decks, with new note ids.
   */
  ifHere?: "update" | "keepBoth";
  /**
   * The id of a deck here: every card of the file that banki does not have goes in it, and no deck is made.
   * The cards that are here stay where they are and follow the rules of `update`, so there is no question to ask.
   */
  into?: number;
  /** Save nothing: the result says what the import would do (`cards`). A deck that would be made has id 0. */
  look?: boolean;
}

/** A card as its two sides show (HTML). */
export type CardText = { front: string; back: string };

/** The cards an import brings, for the person to check first. At most `MAX_LOOK` of each. */
export interface CardsFound {
  added: CardText[];
  /** The note changes. `was`: the sides before. */
  changed: (CardText & { was: CardText })[];
  /** Only the progress changes: the file's is newer. */
  progress: CardText[];
  /** How many cards `progress` stands for. The others of `UpdateCounts.updated` are in `changed`. */
  progressCount: number;
}
export const MAX_LOOK = 1000;

/** What one deck of the file brought in. */
export interface ImportedDeck {
  id: number;
  /** The full name, `Parent::Child` for a sub-deck. */
  name: string;
  emoji: EmojiId;
  cover: CoverId;
  cards: number;
  /** Cards that came with due dates or review history. */
  withHistory: number;
  /** Media files the cards use and the file holds. */
  media: number;
  /** Images the cards use and the file does not hold. */
  missingImages: number;
  /** Sounds the cards use and the file does not hold. */
  missingSounds: number;
  /** Cards kept but not shown (image occlusion, scripts, LaTeX, text-to-speech). */
  cannotShow: number;
}

export interface ImportResult {
  decks: ImportedDeck[];
  /** false when the file was exported without scheduling: all cards are new. */
  hasScheduling: boolean;
  /** What a new import added, so it can be taken back (`undoImport`). Not set when it changed notes that were here. */
  made?: ImportMade;
  /** Set after `ifHere: "update"` and `into`: what the update did, in cards. */
  update?: UpdateCounts;
  /** Set by `look`. */
  cards?: CardsFound;
}

/** The rows and files an import added. */
export interface ImportMade {
  decks: number[];
  cards: number[];
  media: string[];
}

export interface UpdateCounts {
  /** Cards whose note text or progress changed to what the file holds. */
  updated: number;
  /** Cards that were not in banki. */
  added: number;
  /** Cards that stay as they were: the file had nothing newer. */
  kept: number;
  /** Cards of notes banki leaves alone because their note type differs from the one here. */
  skipped: number;
}

export type Importer = (bytes: Uint8Array, options: ImportOptions) => Promise<ImportResult>;
