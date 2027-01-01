import { addList, checkList, type AddedList, type ListCheck, type ListInput } from "./add-list";
import { uuid } from "./crypto";
import { deckRows, type DeckRowOfCard } from "./deck-sheet";
import { previewReplace, replaceText, type Replaced, type ReplacePlan, type Replacement } from "./replace";
import type { Backup } from "./backup";
import type { Exporter } from "./export/export-apkg";
import { nextDayStart } from "./day";
import { deckCounts, createReviews, newToday, type Run } from "./review";
import { createScheduler, type Rating } from "./schedule";
import { loadSettings, newDeckOptions, saveSettings, type Settings } from "./settings";
import type { ImportMade, ImportOptions, ImportResult, Importer } from "./import/types";
import * as occlusion from "./occlusion-notes";
import * as cloze from "./cloze-notes";
import { unwrapClozes } from "./cloze";
import { newPictureName, newSoundName, pictureStatements, purgeStatements, readMedia, type MediaFile, type NewPicture, type PictureExt } from "./media";
import { readSides, shownText, type CardPicture, type SideRow, type TypedAnswer } from "./sides";
import { NO_STUDY_OPTIONS, readStudyOptions, sameStudyOptions, type StudyOptions } from "./study-options";
import type { CardKind } from "./card-kind";
import * as move from "./move";
import { canUndoImport, undoImport } from "./undo-import";
import { cardHistory, type HistoryEntry } from "./card-history";
import { startAgain, type RestartedCards } from "./start-again";
import { readProgress, type Progress } from "./progress";
import { cardFilter, changeTags, deckFilters, parseTags, setStarred, spellTags, tagsOf, type CardFilter, type DeckFilters, type StarredCards, type TaggedCards } from "./organise";
import { migrate } from "./schema";
import { checkShownRules, settleShows } from "./shows";
import { ancestors, subtree } from "./tree-sql";
import type { SqlValue, Store } from "./store";
import * as syncState from "./sync/state";
import { sync, type SyncOptions, type SyncResult } from "./sync/sync";

export type Clock = { now(): number };

export type { Run, Said } from "./review";
export type { Progress } from "./progress";
export type { Rating } from "./schedule";
export type { Aim, Settings } from "./settings";
export type { SyncOptions, SyncResult } from "./sync/sync";
export type { SyncApi } from "./sync/api";
export type { CardFilter, DeckFilters, StarredCards, TaggedCards } from "./organise";
export type { MediaFile, NewPicture, PictureExt } from "./media";

/** The order in which a deck gives out its new cards: the one they were added in, or a mixed one (ADR 0017). */
export type NewOrder = "added" | "mixed";

export type CoverId = "sun" | "mist" | "peach";

export type EmojiId = "🇳🇴" | "🌍" | "🐹" | "📚" | "🧠" | "🎸" | "🍜" | "🔭";

export type Deck = {
  id: number;
  /** The deck's own name. A sub-deck "Norsk::Verb" is named "Verb", and its parent is "Norsk". */
  name: string;
  /** The deck this one sits in. null for a top deck. */
  parentId: number | null;
  emoji: EmojiId;
  cover: CoverId;
  newPerDay: number;
  newOrder: NewOrder;
  createdAt: number;
  /** Type the answer and read aloud. A deck with none saved uses those of the deck above. */
  study: StudyOptions;
  /** The deck whose saved options `study` are: this one or one above it. null: none saved. */
  studyFrom: number | null;
  /** All cards in the deck. A parent counts its sub-decks too, in this and the counts below. */
  cards: number;
  /** Cards banki keeps but cannot show (see `canShow`). They are in `cards`, and in no count below. */
  cannotShow: number;
  /** Cards due today: reviews due before the study day ends, learning cards due soon. Paused cards are left out. */
  due: number;
  /** New cards to study today: up to `newPerDay`, less the ones already introduced today. Each sub-deck keeps its own limit. */
  new: number;
  /** New cards in the deck that are not paused, whatever today's limit is. "Study more" draws from these. */
  newAvailable: number;
};

/** A deck with its sub-decks, in the order they were made. Their counts are in the parent's counts. */
export type DeckNode = Deck & { children: DeckNode[] };

/** A deck of `flatDecks`, with its full name. */
export type FlatDeck = DeckNode & { path: string };

/** Every deck of the tree in one list, a parent before its sub-decks. `path` is the full name, "Norsk::Verb". */
export const flatDecks = (decks: DeckNode[], prefix = ""): FlatDeck[] =>
  decks.flatMap((d) => [{ ...d, path: prefix + d.name }, ...flatDecks(d.children, `${prefix}${d.name}::`)]);

/** The ids of a deck's ancestors and descendants (not the deck). */
export const relatives = (decks: FlatDeck[], id: number): Set<number> => {
  const deck = decks.find((d) => d.id === id);
  const below = (d: DeckNode): number[] => d.children.flatMap((c) => [c.id, ...below(c)]);
  const ids = new Set(deck ? below(deck) : []);
  for (let up = deck?.parentId; up != null; up = decks.find((d) => d.id === up)?.parentId) ids.add(up);
  return ids;
};

export type CardState = "new" | "learning" | "review" | "relearning";

export type Card = {
  id: number;
  deckId: number;
  front: string;
  back: string;
  /** The schedule. A card text edit never changes `state` or `due`. */
  state: CardState;
  /** When the card is due (UTC ms). null for a new card. */
  due: number | null;
  createdAt: number;
  /** The text comes from a note with more than one card. An edit changes all of them. */
  linked: boolean;
  /** How many cards an edit of this card changes, this one too: the cards of its note that show a field it edits. */
  cardsChanged: number;
  /** What banki can do with the card: "basic" and "reversed" show, "cloze" shows only, "other" is kept but not shown. */
  kind: CardKind;
  /**
   * The stored text of the field that an edit of each side changes. A side can show the words of its template
   * too, so an editor opens this and not the side. null: the side is read-only.
   */
  editable: { front: string | null; back: string | null };
  /** The card is paused (Anki: suspended). It stays out of review. */
  paused: boolean;
  /** The card has one of Anki's flags. */
  starred: boolean;
  /** The tags of the card's note, so its partner has them too. */
  tags: string[];
  /** The second card of a two-way note: it asks what the first one answers. */
  mirrored?: boolean;
  /** The answer to type, when the card's template says (see `answerToType`). */
  typed?: TypedAnswer;
  /** An image occlusion card: its picture and boxes. */
  occlusion?: CardPicture;
};

export type CardText = { front: string; back: string };

/** `reversed`: the card is also asked back to front. `pictures`: the new files that the text names. */
export type NewCard = { reversed?: boolean; pictures?: NewPicture[]; tags?: string[] };

/** What `editCard` changes. A part that is left out stays as stored. */
export type CardEdit = Partial<CardText> & { tags?: string[] };

/** A page of cards: the ones after card `after`, at most `limit`. */
export type CardPage = CardFilter & { after?: number; limit?: number };

/** A picture card or fill-the-blank card that was just changed: how many cards were made and taken away. */
export type ChangedOcclusion = { added: number; removed: number; undo(): Promise<void> };

/** A card that was just deleted. `undo` puts it back exactly as it was. */
export type DeletedCard = { undo(): Promise<Card> };
/** Cards that were just deleted. `undo` puts them back exactly as they were. */
export type DeletedCards = { count: number; undo(): Promise<void> };
/** Cards that were just moved: `ids` are the ones that were in another deck. `undo` puts each back where it was. */
export type MovedCards = { ids: number[]; undo(): Promise<void> };
/** A deck that was just moved. Its name has "(2)" or more when the old one was taken. `undo` puts it back, with its old name. */
export type MovedDeck = { deck: Deck; undo(): Promise<void> };

export interface Engine {
  /** With `parentId`, a sub-deck of that deck. A name that a sibling there has gets "(2)". */
  createDeck(name: string, parentId?: number): Promise<DeckNode>;
  /** Put a deck, with its sub-decks, in another deck, or at the top (`null`). Throws when the new place is the deck or below it. */
  moveDeck(id: number, parentId: number | null): Promise<MovedDeck>;
  /** Put cards in a deck. Schedules, history, pauses, flags and the order of new cards stay. */
  moveCards(cardIds: number[], deckId: number): Promise<MovedCards>;
  deleteCards(cardIds: number[]): Promise<DeletedCards>;
  /** The ids of every card that `listCards` would find with no page. */
  cardIds(deckId: number, query?: string, filter?: CardFilter): Promise<number[]>;
  /** The top decks, each with its `children`. A parent's counts include its sub-decks. */
  listDecks(): Promise<DeckNode[]>;
  renameDeck(id: number, name: string): Promise<Deck>;
  setCover(id: number, cover: { cover: CoverId; emoji: EmojiId }): Promise<Deck>;
  /** A whole number, 0 or more. */
  setNewPerDay(id: number, count: number): Promise<Deck>;
  setNewOrder(id: number, order: NewOrder): Promise<Deck>;
  /** Save the options of a deck for itself and the sub-decks that have none. Options equal to those above are not saved, so the deck follows that one. */
  setStudyOptions(id: number, options: StudyOptions): Promise<void>;
  /** Hides the deck and its sub-decks. `undeleteDeck` brings them back as they were. A deleted deck goes for good when the engine starts an hour or more after the delete. */
  deleteDeck(id: number): Promise<Deck>;
  undeleteDeck(id: number): Promise<Deck>;
  /** With `reversed`, one note with two cards. Gives the front-to-back one. */
  addCard(deckId: number, text: CardText, more?: NewCard): Promise<Card>;
  /** Make picture cards, one per box, and give them. */
  addOcclusion(deckId: number, note: occlusion.NewOcclusion, pictures?: NewPicture[]): Promise<Card[]>;
  /** What an editor of a picture card works on. null: the card is not one. */
  occlusionNote(cardId: number): Promise<occlusion.OcclusionNote | null>;
  /** Change the boxes and words of a picture card and the other cards of its picture (see `editOcclusion`). */
  editOcclusion(cardId: number, change: occlusion.OcclusionChange): Promise<ChangedOcclusion>;
  /** Make fill-the-blank cards, one per blank number, and give them. */
  addCloze(deckId: number, note: cloze.NewCloze, pictures?: NewPicture[]): Promise<Card[]>;
  /** What an editor of a fill-the-blank card works on. null: the card is not one. */
  clozeNote(cardId: number): Promise<cloze.ClozeNote | null>;
  /** Change the fields of a fill-the-blank card and the other cards of its text (see `editCloze`). */
  editCloze(cardId: number, change: cloze.ClozeChange, pictures?: NewPicture[]): Promise<ChangedOcclusion>;
  /** The name to give a new picture in card text: by its content, and not the name of another file here. Stores nothing. */
  pictureName(bytes: Uint8Array, ext: PictureExt): Promise<string>;
  /** The name for a new sound file. `pending` are files that are not saved yet. */
  soundName(wanted: string, bytes: Uint8Array, pending?: NewPicture[]): Promise<string>;
  /** The cards of a list (see `parseList`), all or nothing, in one deck. A card the deck has already is not added. Throws like `addCard` and `createDeck`. */
  addList(input: ListInput): Promise<AddedList>;
  /** Which cards of a list `addList` would add to this deck: the function sorts a list. null for a new deck. */
  listCheck(deckId: number | null): Promise<ListCheck>;
  getCard(id: number): Promise<Card | null>;
  /** Star or unstar these cards (ADR 0011). */
  setStarred(cardIds: number[], starred: boolean): Promise<StarredCards>;
  /** The tags of these cards, and how many other cards share their notes. */
  tagsOf(cardIds: number[]): Promise<{ tags: string[]; others: number }>;
  /** Add or remove tags on the notes of these cards. */
  changeTags(cardIds: number[], tags: { add?: string[]; remove?: string[] }): Promise<TaggedCards>;
  /** How many cards of a deck and its sub-decks each filter finds. */
  deckFilters(deckId: number): Promise<DeckFilters>;
  /** Review the cards that `listCards` finds with no page, but not the paused ones and not those banki cannot show (ADR 0011). */
  studyThese(deckId: number, query: string, filter: CardFilter): Promise<Run>;
  /** How many cards `studyThese` would show. */
  countThese(deckId: number, query: string, filter: CardFilter): Promise<number>;
  /** The cards of one deck and its sub-decks, oldest first. `query` keeps cards whose front or back holds that text. */
  listCards(deckId: number, query?: string, page?: CardPage): Promise<Card[]>;
  /** How many cards `listCards` would find with no page. */
  countCards(deckId: number, query?: string, filter?: CardFilter): Promise<number>;
  /** Pause or unpause these cards. A paused card stays out of review. Its schedule does not change, and its partner from the same note does not either. Gives the ids it changed. */
  setPaused(cardIds: number[], paused: boolean): Promise<number[]>;
  /** The review log of a card, newest first (see `cardHistory`). */
  cardHistory(cardId: number): Promise<HistoryEntry[]>;
  /** Make these cards new again, as Anki's "Forget" (see `startAgain`). */
  startAgain(cardIds: number[]): Promise<RestartedCards>;
  /** Unpause every paused card of a deck and its sub-decks. Gives their ids, so it can be taken back. */
  unpauseAll(deckId: number): Promise<number[]>;
  /** When the next card of the deck and its sub-decks comes after now (ms), or null when none will. A paused card never does. New cards that wait come with the next day. */
  nextDue(deckId: number): Promise<number | null>;
  /** Change the text or the tags. The schedule stays. A linked card (two-way) changes all the cards of its note. */
  /** `pictures`: the new files that the text names. */
  editCard(id: number, edit: CardEdit, pictures?: NewPicture[]): Promise<Card>;
  deleteCard(id: number): Promise<DeletedCard>;
  /** The stored files with these names, as card text names them. A name that is not stored is left out. */
  media(names: string[]): Promise<Map<string, MediaFile>>;
  /** Review the cards of a deck that are due today, then today's new cards. Every rating is saved at once. */
  startRun(deckId: number): Promise<Run>;
  /** Review the next `count` new cards of a deck, past today's limit. */
  studyMore(deckId: number, count: number): Promise<Run>;
  /** Review a deck that is done for today and has reviews due tomorrow: those cards, now. See ADR 0008. */
  studyAhead(deckId: number): Promise<Run>;
  /** How many cards `studyAhead` would show. */
  countAhead(deckId: number): Promise<number>;
  /**
   * The cards of every deck that hold each word of `query` (2 characters or more), the best first, at most `limit`.
   * Stops and gives nothing when `signal` aborts.
   */
  findCards(query: string, options: { limit: number; signal?: AbortSignal }): Promise<Card[]>;
  /** What is coming, how well you remember, where the cards stand and what you did. For one deck and its sub-decks, or for all decks. See ADR 0010. */
  progress(deckId?: number): Promise<Progress>;
  /** How many ratings given in banki after `time` (ms) are kept. Undo takes one away. */
  ratingsSince(time: number): Promise<number>;
  /**
   * Import an Anki package (.apkg or .colpkg). All or nothing: a cancel or an error leaves no data.
   * Throws `NotAnAnkiDeck`, `BrokenFile`, `TooLarge`, `TooOld`, `AlreadyHere` (unless `ifHere` says what to do), `OutOfRoom`, `StorageBlocked`, or the signal's abort error.
   */
  importApkg(bytes: Uint8Array, options?: ImportOptions): Promise<ImportResult>;
  /** What `importApkg` would do with the same options. Saves nothing, and throws the same errors. */
  lookApkg(bytes: Uint8Array, options?: Omit<ImportOptions, "look">): Promise<ImportResult>;
  /** A new import that no card of was reviewed yet can be taken back. */
  canUndoImport(made: ImportMade): Promise<boolean>;
  /** Takes a new import back (see `undoImport`). false: a card was reviewed, and nothing changed. */
  undoImport(made: ImportMade): Promise<boolean>;
  /** One file with every deck, card, review row and file of media. See `Backup`. */
  backup(): Promise<Uint8Array>;
  /** A deck with its sub-decks, cards, progress, review rows and media as an Anki package (.apkg, new format). Throws `DeckNotFound`. */
  exportApkg(deckId: number): Promise<Uint8Array>;
  /** Every card of the deck that banki can show, as rows for a CSV file or a printed page. */
  deckRows(deckId: number): Promise<DeckRowOfCard[]>;
  /** The oldest card of the deck and its sub-decks, not `except`, whose front shows the same words as this field. null: none, or no words. */
  sameFront(deckId: number, field: string, except?: number): Promise<Card | null>;
  /** What `replaceText` would change in these cards. Writes nothing. */
  previewReplace(cardIds: number[], replacement: Replacement): Promise<ReplacePlan>;
  /** Replaces text in these cards, in one transaction. Sides banki cannot edit stay (see `replace.ts`). */
  replaceText(cardIds: number[], replacement: Replacement): Promise<Replaced>;
  /** Replaces all data with a backup, all or nothing. Throws `NotABackup`, `BackupTooNew`, `BrokenBackup`, `OutOfRoom`, `StorageBlocked`. */
  restore(bytes: Uint8Array): Promise<void>;
  /** The choices for the whole app. */
  getSettings(): Promise<Settings>;
  /** Save some of them. A new aim moves no due time. A new hour of the day keeps each card on its study day. */
  setSettings(change: Partial<Settings>): Promise<Settings>;
  /** Starts sync for a login that signed in. `server` is the id from `hello`. Throws `OtherLogin` when the decks here belong to another login. */
  syncOn(user: string, server: string): Promise<void>;
  /** Stops sync and keeps the decks. */
  syncOff(): Promise<void>;
  /** The login that the decks here belong to, or null with sync off. */
  syncLogin(): Promise<string | null>;
  /** One sync (ADR 0018). Calls run one after another. With sync off it does nothing. Throws `SignedOut`, `Offline`, `WrongFormat`, `ServerError`, or the abort error. */
  sync(options: SyncOptions): Promise<SyncResult>;
  /** How many changes wait to be sent. */
  unsent(): Promise<number>;
  /** Removes every deck, card, file and choice from this device and stops sync, for sign out. Nothing is sent. */
  clear(): Promise<void>;
  /** Calls `listener` after every write that adds, edits or deletes decks or cards (also Undo of a delete, import and restore), but not after a rating. Gives back a function that stops it. */
  onContentChange(listener: () => void): () => void;
  /**
   * Calls `listener` when a sync got pictures or sound: at the end, and every few seconds of a long fetch. No card
   * changed: a screen only reads the files that it did not find. Gives back a function that stops it.
   */
  onMediaChange(listener: () => void): () => void;
}

/** The writes that change decks or cards. A review rating is not one. */
const CONTENT_WRITES = ["createDeck", "moveDeck", "moveCards", "deleteCards", "renameDeck", "setCover", "setNewPerDay", "setNewOrder", "setStudyOptions", "deleteDeck", "undeleteDeck", "addCard", "addOcclusion", "editOcclusion", "addCloze", "editCloze", "editCard", "setPaused", "unpauseAll", "startAgain", "setStarred", "changeTags", "deleteCard", "importApkg", "undoImport", "restore", "replaceText", "setSettings", "clear"] as const;

/** Built-in drawings. */
export const COVERS: CoverId[] = ["sun", "mist", "peach"];
/** Built-in emoji. */
export const EMOJI: EmojiId[] = ["🇳🇴", "🌍", "🐹", "📚", "🧠", "🎸", "🍜", "🔭"];
export const DEFAULT_EMOJI: EmojiId = "📚";
/** Longest deck name. The name fields stop at it. */
export const MAX_NAME = 100;

type DeckRow = { id: number; name: string; parent_id: number | null; emoji: EmojiId; cover: CoverId; new_per_day: number; new_mixed: number; created_at: number; study_options: string | null };
type DeckCountRow = DeckRow & { card_count: number; hidden_count: number; due_count: number; new_available: number; introduced: number };
type CardRow = SideRow & {
  id: number;
  deck_id: number;
  state: CardState;
  due: number | null;
  suspended: number;
  flags: number;
  created_at: number;
};

const toDeck = (r: DeckRow & Partial<DeckCountRow>): Deck => ({
  id: r.id,
  name: r.name,
  parentId: r.parent_id,
  emoji: r.emoji,
  cover: r.cover,
  newPerDay: r.new_per_day,
  newOrder: r.new_mixed ? "mixed" : "added",
  createdAt: r.created_at,
  study: readStudyOptions(r.study_options) ?? NO_STUDY_OPTIONS,
  studyFrom: readStudyOptions(r.study_options) ? r.id : null,
  cards: r.card_count ?? 0,
  cannotShow: r.hidden_count ?? 0,
  due: r.due_count ?? 0,
  new: newToday(r.new_per_day, r.introduced ?? 0, r.new_available ?? 0),
  newAvailable: r.new_available ?? 0,
});

/** The decks of one list as a tree. A parent adds its sub-decks to its counts. A deck whose parent is not in the list is a top deck. */
const toTree = (rows: DeckCountRow[]): DeckNode[] => {
  const byId = new Map(rows.map((r) => [r.id, { ...toDeck(r), children: [] as DeckNode[] }]));
  const top: DeckNode[] = [];
  for (const deck of byId.values()) (byId.get(deck.parentId ?? -1)?.children ?? top).push(deck);
  const add = (deck: DeckNode) => {
    for (const child of deck.children) {
      add(child);
      deck.cards += child.cards;
      deck.cannotShow += child.cannotShow;
      deck.due += child.due;
      deck.new += child.new;
      deck.newAvailable += child.newAvailable;
    }
  };
  top.forEach(add);
  // Parents first: a deck with no options of its own takes those of the deck above.
  const inherit = (deck: DeckNode) => {
    for (const child of deck.children) {
      if (child.studyFrom === null) Object.assign(child, { study: deck.study, studyFrom: deck.studyFrom });
      inherit(child);
    }
  };
  top.forEach(inherit);
  return top;
};

/** Front and back come from the note's fields, as the templates of its note type say (`sides.ts`). */
const toCard = (r: CardRow): Card => {
  const sides = readSides(r);
  const values: string[] = JSON.parse(r.fields);
  const stored = (at: number | null) => (at === null ? null : (values[at] ?? ""));
  return {
    id: r.id,
    deckId: r.deck_id,
    front: sides.front,
    back: sides.back,
    kind: sides.cardKind,
    editable: { front: stored(sides.edit.front), back: stored(sides.edit.back) },
    state: r.state,
    due: r.due,
    createdAt: r.created_at,
    linked: sides.cardsChanged > 1,
    cardsChanged: sides.cardsChanged,
    paused: r.suspended === 1,
    starred: (r.flags & 7) !== 0,
    tags: JSON.parse(r.tags),
    ...(sides.cardKind === "reversed" && r.ord > 0 && { mirrored: true }),
    ...(sides.typed && { typed: sides.typed }),
    ...(sides.occlusion && { occlusion: sides.occlusion }),
  };
};

/** A card with what its sides are made of. Only cards in a deck that is not deleted. */
const CARD_SQL = `SELECT card.id, card.deck_id, card.ord, card.state, card.due, card.created_at, card.suspended, card.flags, note.kind, note.fields, note.field_names, note.tags,
    json_extract(note.source, '$.kind', '$.originalStockKind', '$.templates') AS note_type,
    substr(json_extract(note.source, '$.css'), 1, 8000) AS css,
    (SELECT group_concat(sibling.ord) FROM card sibling WHERE sibling.note_id = card.note_id) AS ords
  FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id`;


/** The decks that are `deckId` and the live decks below it, as a subquery. */
const IN_TREE = `card.deck_id IN (WITH RECURSIVE ${subtree()} SELECT id FROM tree)`;

/** A query as it is compared with the words of a card: "Å" is "å", also when it is written as two signs. */
const needleOf = (query: string) => query.trim().toLowerCase().normalize("NFC").replace(/\s+/g, " ");

const START = "(^|[^\\p{L}\\p{N}])";

/** How good a hit is, lower is better. `text` is the front and the back, one line each. null: a word is missing. */
const hitRank = (text: string, needle: string, words: string[], startsAWord: RegExp): number | null => {
  if (!words.every((w) => text.includes(w))) return null;
  const front = text.slice(0, text.indexOf("\n"));
  if (front === needle) return 0;
  if (front.startsWith(needle)) return 1;
  if (!words.every((w) => front.includes(w))) return 4;
  return startsAWord.test(front) ? 2 : 3;
};

const cleanSide = (side: "front" | "back", raw: string): string => {
  const text = raw.trim();
  if (!text) throw new Error(`A card needs a ${side}.`);
  return text;
};

const cleanText = ({ front, back }: CardText): CardText => ({ front: cleanSide("front", front), back: cleanSide("back", back) });

/** SQL that picks the next cover from the number of decks, so one INSERT does the whole job. */
const NEXT_COVER = `CASE (SELECT COUNT(*) FROM live_deck) % ${COVERS.length} ${COVERS.map((c, i) => `WHEN ${i} THEN '${c}'`).join(" ")} END`;

const { NO_DECK } = move;
const NO_CARD = "That card is not there.";

/** A deck name: trimmed, not empty, not too long. */
const cleanName = (raw: string) => {
  const name = raw.trim();
  if (!name) throw new Error("A deck needs a name.");
  if (name.length > MAX_NAME) throw new Error(`A deck name can be ${MAX_NAME} characters at most.`);
  return name;
};

/** How long Undo works after a delete. A second tab that starts inside this time keeps the deck. */
const UNDO_MS = 60 * 60 * 1000;

const one = (rows: DeckRow[]): Deck => {
  if (!rows[0]) throw new Error(NO_DECK);
  return toDeck(rows[0]);
};

/** Start the engine. Pure TypeScript: the store and the clock come from outside. */
export async function createEngine({ store, clock, importer, backup, exporter }: { store: Store; clock: Clock; /** Runs `importApkg`. In the browser this is a Web Worker. */ importer: Importer; /** Runs `backup` and `restore`. The same Web Worker. */ backup: Backup; /** Runs `exportApkg`. The same Web Worker. */ exporter: Exporter }): Promise<Engine> {
  await migrate(store);
  // Before anything asks what today is.
  let settings = await loadSettings(store);
  await checkShownRules(store);
  await store.batch(await purgeStatements(store, clock.now() - UNDO_MS));

  /** Writes a note and a card in one statement (see `card_in` in the schema). A note that is there gets one more card. */
  const insertCard = (v: Record<string, SqlValue>) => ({
    sql: `INSERT INTO card_in (${Object.keys(v).join(", ")}) VALUES (${Object.keys(v).map(() => "?").join(", ")})`,
    params: Object.values(v),
  });

  /** Change a live deck and give it back. `set` is the SQL after SET, with `?` for each of `params`. */
  const updateDeck = async (id: number, set: string, params: SqlValue[]) =>
    one(await store.all<DeckRow>(`UPDATE deck SET ${set} WHERE id = ? AND deleted_at IS NULL RETURNING *`, [...params, id]));

  const getCard = async (id: number) => {
    const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
    return row ? toCard(row) : null;
  };
  const reviews = createReviews({ store, clock, scheduler: await createScheduler(), aim: () => settings.aim, getCard });

  /**
   * The words each card shows, for search, by card id. The search runs here and not in SQL, because what a card
   * shows comes from its templates, and to work that out for a big deck at every key press is slow.
   * A write forgets the cards whose words it changed.
   */
  const shown = new Map<number, string>();
  /** Counts the writes that changed words, so a read that one landed in is thrown away. */
  let rewrites = 0;
  /** Drop the words of these cards, or of every card. */
  const forget = (ids?: number[]) => {
    rewrites++;
    if (ids) for (const id of ids) shown.delete(id);
    else shown.clear();
  };
  /** Drop the words of every card of these cards' notes. A write that changes a note must call it. */
  const forgetNotesOf = async (cardIds: number[]) => {
    const ids = (await store.all<{ id: number }>("SELECT id FROM card WHERE note_id IN (SELECT note_id FROM card WHERE id IN (SELECT value FROM json_each(?)))", [JSON.stringify(cardIds)])).map((r) => r.id);
    forget(ids);
  };

  /**
   * A change of a note that can add and remove cards, and its undo, with the words of all its cards dropped.
   * The edited card itself can go, so the note is read first.
   */
  const editNote = async (cardId: number, edit: () => Promise<ChangedOcclusion>): Promise<ChangedOcclusion> => {
    const noteId = (await store.all<{ note_id: number }>("SELECT note_id FROM card WHERE id = ?", [cardId]))[0]?.note_id ?? null;
    const cards = async () => (await store.all<{ id: number }>("SELECT id FROM card WHERE note_id = ?", [noteId])).map((r) => r.id);
    const write = async <T>(work: () => Promise<T>): Promise<T> => {
      const before = await cards();
      const done = await work();
      forget([...before, ...(await cards())]);
      return done;
    };
    const { added, removed, undo } = await write(edit);
    return { added, removed, undo: () => write(undo).then(contentChanged) };
  };

  /** Cards read at a time. Between two reads the page can take a key press. */
  const READ = 500;

  /** Put the words of the cards that are not in `shown` into it. false: `signal` aborted, so stop. */
  const readShown = async (ids: number[], signal?: AbortSignal) => {
    for (;;) {
      if (signal?.aborted) return false;
      // All of them at each turn: a write may have dropped one that was read.
      const unread: number[] = [];
      for (let i = 0; i < ids.length && unread.length < READ; i++) if (!shown.has(ids[i])) unread.push(ids[i]);
      if (unread.length === 0) return true;
      const before = rewrites;
      const rows = await store.all<CardRow>(`${CARD_SQL} WHERE card.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(unread)]);
      if (before !== rewrites) continue;
      for (const row of rows) {
        const { front, back } = readSides(row);
        shown.set(row.id, `${shownText(front)}\n${shownText(back)}`.normalize("NFC"));
      }
      // A card that is gone has no row. Do not ask for it again.
      for (const id of unread) if (!shown.has(id)) shown.set(id, "");
    }
  };

  /** The ids of the cards after `after` whose front or back shows `query` (from `needleOf`, not empty), oldest first. */
  const search = async (deckId: number, needle: string, after: number, filter: CardFilter): Promise<number[]> => {
    const { where, params } = await cardFilter(store, deckId, filter);
    const ids = (await store.all<{ id: number }>(`SELECT card.id FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${where} AND card.id > ? ORDER BY card.id`, [...params, after])).map((r) => r.id);
    await readShown(ids);
    return ids.filter((id) => shown.get(id)?.includes(needle));
  };

  const listeners = new Set<() => void>();
  const mediaListeners = new Set<() => void>();
  const contentChanged = () => {
    listeners.forEach((l) => l());
  };

  /** A sync runs alone. `clear` and `syncOff` stop it first. */
  let syncing: Promise<unknown> = Promise.resolve();
  let stop: AbortController | null = null;
  const stopSync = async () => {
    stop?.abort();
    await syncing;
  };
  const synced = async (content: boolean) => {
    if (!content) return;
    // A new row can take the id of a deleted one, and the choices can come from another device.
    forget();
    settings = await loadSettings(store);
    contentChanged();
  };

  const engine: Engine = {
    syncOn: (user, server) => syncState.turnOn(store, user, server),
    async syncOff() {
      await stopSync();
      await syncState.turnOff(store);
    },
    async syncLogin() {
      const [row] = await store.all<{ user_id: string | null }>("SELECT user_id FROM sync_state WHERE enabled");
      return row?.user_id ?? null;
    },
    sync(options) {
      const run = syncing.then(async () => {
        const controller = (stop = new AbortController());
        const abort = () => controller.abort(options.signal?.reason);
        options.signal?.addEventListener("abort", abort, { once: true });
        try {
          if (options.signal?.aborted) abort();
          return await sync(store, { ...options, signal: controller.signal }, { onWrite: synced, onFiles: () => mediaListeners.forEach((l) => l()), maxName: MAX_NAME });
        } finally {
          options.signal?.removeEventListener("abort", abort);
          stop = null;
        }
      });
      syncing = run.catch(() => {});
      return run;
    },
    unsent: () => syncState.unsent(store),
    async clear() {
      await stopSync();
      await syncState.clear(store);
      forget();
      settings = await loadSettings(store);
    },
    startRun: reviews.startRun,
    studyMore: reviews.studyMore,
    studyAhead: reviews.studyAhead,
    countAhead: reviews.countAhead,
    studyThese: async (deckId, query, filter) => reviews.studyThese(deckId, await engine.cardIds(deckId, query, filter)),
    countThese: async (deckId, query, filter) => reviews.countThese(await engine.cardIds(deckId, query, filter)),
    setStarred: async (cardIds, starred) => {
      const changed = await setStarred(store, cardIds, starred);
      return { ids: changed.ids, undo: () => changed.undo().then(contentChanged) };
    },
    deckFilters: (deckId) => deckFilters(store, deckId),
    tagsOf: (cardIds) => tagsOf(store, cardIds),
    changeTags: async (cardIds, tags) => {
      const changed = await changeTags(store, cardIds, tags, clock.now());
      // A template can show text only on a card with tags.
      await forgetNotesOf(cardIds);
      return { count: changed.count, undo: async () => { await changed.undo(); await forgetNotesOf(cardIds); contentChanged(); } };
    },

    async findCards(query, { limit, signal }) {
      const needle = needleOf(query);
      if (needle.length < 2) return [];
      const ids = (await store.all<{ id: number }>("SELECT card.id FROM card JOIN live_deck ON live_deck.id = card.deck_id ORDER BY card.id")).map((r) => r.id);
      if (!(await readShown(ids, signal))) return [];
      const words = needle.split(" ");
      const startsAWord = new RegExp(START + words[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u");
      const hits: { id: number; rank: number }[] = [];
      for (const id of ids) {
        const rank = hitRank(shown.get(id) ?? "", needle, words, startsAWord);
        if (rank !== null) hits.push({ id, rank });
      }
      const best = hits.sort((a, b) => a.rank - b.rank || a.id - b.id).slice(0, limit).map((h) => h.id);
      const rows = await store.all<CardRow>(`${CARD_SQL} WHERE card.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(best)]);
      return signal?.aborted ? [] : best.flatMap((id) => rows.filter((r) => r.id === id).map(toCard));
    },

    progress: (deckId) => readProgress(store, clock.now(), deckId),

    async ratingsSince(time) {
      const [row] = await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review WHERE reviewed_at > ? AND before IS NOT NULL AND rating > 0", [time]);
      return row.n;
    },

    async createDeck(rawName, parentId) {
      let name = cleanName(rawName);
      if (parentId !== undefined) {
        if (!(await store.all("SELECT 1 FROM live_deck WHERE id = ?", [parentId])).length) throw new Error(NO_DECK);
        name = await move.freeName(store, name, parentId, MAX_NAME);
      }
      // A sub-deck has no options of its own: it uses those of the deck above.
      const options = parentId === undefined ? newDeckOptions(settings) : null;
      // One statement: two decks made at the same time cannot mix up their rows.
      const [row] = await store.all<DeckRow>(
        `INSERT INTO deck (name, parent_id, emoji, cover, new_per_day, created_at, study_options)
         VALUES (?, ?, ?, ${NEXT_COVER}, ?, ?, ?) RETURNING *`,
        [name, parentId ?? null, DEFAULT_EMOJI, settings.newPerDay, clock.now(), options],
      );
      if (!row) throw new Error("The deck was not saved.");
      return { ...toDeck(row), children: [] };
    },

    // Two sub-decks of one deck cannot have one name: an export of the deck needs that.
    async renameDeck(id, rawName) {
      const name = cleanName(rawName);
      const [row] = await store.all<{ parent_id: number | null }>("SELECT parent_id FROM live_deck WHERE id = ?", [id]);
      return updateDeck(id, "name = ?", [row?.parent_id == null ? name : await move.freeName(store, name, row.parent_id, MAX_NAME, id)]);
    },

    async moveDeck(id, parentId) {
      const moved = await move.moveDeck(store, id, parentId, MAX_NAME);
      const [row] = await store.all<DeckRow>("SELECT * FROM live_deck WHERE id = ?", [id]);
      return { deck: toDeck(row), undo: () => moved.undo().then(contentChanged) };
    },

    async moveCards(cardIds, deckId) {
      const moved = await move.moveCards(store, cardIds, deckId);
      return { ids: moved.ids, undo: () => moved.undo().then(contentChanged) };
    },

    async setStudyOptions(id, options) {
      const decks = flatDecks(await engine.listDecks());
      const deck = decks.find((d) => d.id === id);
      if (!deck) throw new Error(NO_DECK);
      const above = decks.find((d) => d.id === deck.parentId)?.study ?? NO_STUDY_OPTIONS;
      await updateDeck(id, "study_options = ?", [sameStudyOptions(options, above) ? null : JSON.stringify(options)]);
    },

    async deleteCards(cardIds) {
      const gone = await move.deleteCards(store, cardIds);
      // A new card can take the id of a deleted one.
      forget(cardIds);
      return { count: gone.count, undo: () => gone.undo().then((back) => (forget(back), contentChanged())) };
    },

    async cardIds(deckId, query = "", filter = {}) {
      const needle = needleOf(query);
      if (needle) return search(deckId, needle, 0, filter);
      const { where, params } = await cardFilter(store, deckId, filter);
      return (await store.all<{ id: number }>(`SELECT card.id FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${where} ORDER BY card.id`, params)).map((r) => r.id);
    },

    async setCover(id, { cover, emoji }) {
      if (!COVERS.includes(cover)) throw new Error("That cover drawing is not built in.");
      if (!EMOJI.includes(emoji)) throw new Error("That emoji is not built in.");
      return updateDeck(id, "cover = ?, emoji = ?", [cover, emoji]);
    },

    async setNewPerDay(id, count) {
      if (!Number.isInteger(count) || count < 0) throw new Error("New cards a day must be a whole number, 0 or more.");
      return updateDeck(id, "new_per_day = ?", [count]);
    },

    setNewOrder: (id, order) => updateDeck(id, "new_mixed = ?", [order === "mixed" ? 1 : 0]),

    // The sub-decks go with the deck, with the same time. Undo brings back the ones that carry that time (a sub-deck that was deleted on its own stays deleted), and the parents above, so the deck is not lost.
    async deleteDeck(id) {
      const rows = await store.all<DeckRow>(
        `WITH RECURSIVE ${subtree()}
         UPDATE deck SET deleted_at = ? WHERE id IN (SELECT id FROM tree) RETURNING *`,
        [id, clock.now()],
      );
      return one(rows.filter((r) => r.id === id));
    },

    async undeleteDeck(id) {
      await store.batch(syncState.keepUndeleted(id));
      const rows = await store.all<DeckRow>(
        `WITH RECURSIVE same(id, parent_id) AS (SELECT id, parent_id FROM deck WHERE deleted_at = (SELECT deleted_at FROM deck WHERE id = ?)),
           ${subtree("tree", "same")}, ${ancestors()}
         UPDATE deck SET deleted_at = NULL
         WHERE id IN (SELECT id FROM tree) OR (EXISTS (SELECT 1 FROM tree) AND id IN (SELECT id FROM above)) RETURNING *`,
        [id, id, id],
      );
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("That deck was not deleted.");
      return toDeck(row);
    },

    async listDecks() {
      await settleShows(store);
      const counts = deckCounts(clock.now());
      return toTree(await store.all<DeckCountRow>(
        `SELECT deck.*, (SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id) AS card_count,
           (SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id AND card.shows = 0) AS hidden_count, ${counts.sql}
         FROM live_deck AS deck ORDER BY created_at, id`,
        counts.params,
      ));
    },

    pictureName: (bytes, ext) => newPictureName(store, bytes, ext),
    soundName: (wanted, bytes, pending) => newSoundName(store, wanted, bytes, pending),

    async addCard(deckId, rawText, { reversed = false, pictures = [], tags = [] } = {}) {
      const { front, back } = cleanText(rawText);
      const guid = uuid();
      const now = clock.now();
      const card = {
        guid, kind: reversed ? "reversed" : "basic", fields: JSON.stringify([front, back]), field_names: JSON.stringify(["Front", "Back"]), tags: JSON.stringify(await spellTags(store, parseTags(tags.join(" ")))),
        mod: now, source: null, note_id: null, card_id: null, deck_id: deckId, ord: 0, state: "new", due: null, created_at: now,
      };
      // One transaction: the pictures are stored only with the card.
      await store.batch([...pictureStatements(pictures, [front, back]), insertCard(card), ...(reversed ? [insertCard({ ...card, ord: 1 })] : [])]);
      const made = await store.all<CardRow>(`${CARD_SQL} WHERE card.note_id = (SELECT id FROM note WHERE guid = ?) ORDER BY card.ord`, [guid]);
      forget(made.map((r) => r.id));
      const [row] = made;
      if (!row) throw new Error("The card was not saved.");
      return toCard(row);
    },

    async addOcclusion(deckId, note, pictures = []) {
      const guid = await occlusion.addOcclusion({ store, now: clock.now(), insertCard }, deckId, note, pictures);
      const cards = (await store.all<CardRow>(`${CARD_SQL} WHERE card.note_id = (SELECT id FROM note WHERE guid = ?) ORDER BY card.ord`, [guid])).map(toCard);
      await forgetNotesOf(cards.map((c) => c.id));
      return cards;
    },

    occlusionNote: (cardId) => occlusion.occlusionNote(store, cardId),

    editOcclusion: (cardId, change) => editNote(cardId, () => occlusion.editOcclusion({ store, now: clock.now(), insertCard }, cardId, change)),

    async addCloze(deckId, note, pictures = []) {
      const guid = await cloze.addCloze({ store, now: clock.now(), insertCard }, deckId, note, pictures);
      return (await store.all<CardRow>(`${CARD_SQL} WHERE card.note_id = (SELECT id FROM note WHERE guid = ?) ORDER BY card.ord`, [guid])).map(toCard);
    },

    clozeNote: (cardId) => cloze.clozeNote(store, cardId),

    editCloze: (cardId, change, pictures = []) => editNote(cardId, () => cloze.editCloze({ store, now: clock.now(), insertCard }, cardId, change, pictures)),

    addList: (input) =>
      addList(
        {
          store,
          now: clock.now(),
          cleanText,
          cleanName,
          cardsIn: (id) => engine.listCards(id),
          newDeck: (name, key) => ({
            sql: `INSERT INTO deck (name, emoji, cover, new_per_day, created_at, import_key, study_options) VALUES (?, ?, ${NEXT_COVER}, ?, ?, ?, ?)`,
            params: [name, DEFAULT_EMOJI, settings.newPerDay, clock.now(), key, newDeckOptions(settings)],
          }),
          changed: () => (forget(), contentChanged()),
        },
        input,
      ),

    listCheck: async (deckId) => checkList(cleanText, deckId === null ? [] : await engine.listCards(deckId)),

    getCard,

    async listCards(deckId, query = "", { after = 0, limit = -1, ...filter } = {}) {
      const needle = needleOf(query);
      if (needle) {
        const found = await search(deckId, needle, after, filter);
        const page = JSON.stringify(limit < 0 ? found : found.slice(0, limit));
        return (await store.all<CardRow>(`${CARD_SQL} WHERE card.id IN (SELECT value FROM json_each(?)) ORDER BY card.id`, [page])).map(toCard);
      }
      const { where, params } = await cardFilter(store, deckId, filter);
      const rows = await store.all<CardRow>(`${CARD_SQL} WHERE ${where} AND card.id > ? ORDER BY card.id LIMIT ?`, [...params, after, limit]);
      return rows.map(toCard);
    },

    async countCards(deckId, query = "", filter = {}) {
      const needle = needleOf(query);
      if (needle) return (await search(deckId, needle, 0, filter)).length;
      const { where, params } = await cardFilter(store, deckId, filter);
      const [row] = await store.all<{ n: number }>(`SELECT COUNT(*) AS n FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${where}`, params);
      return row.n;
    },

    async nextDue(deckId) {
      await settleShows(store);
      const [row] = await store.all<{ due: number | null }>(
        `SELECT MIN(card.due) AS due FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${IN_TREE} AND card.suspended = 0 AND card.shows = 1 AND card.state != 'new' AND card.due > ?`,
        [deckId, clock.now()],
      );
      const due = row?.due ?? null;
      const waiting = await store.all(
        `SELECT 1 FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${IN_TREE} AND card.suspended = 0 AND card.shows = 1 AND card.state = 'new' AND live_deck.new_per_day > 0 LIMIT 1`,
        [deckId],
      );
      const tomorrow = nextDayStart(clock.now());
      return waiting.length > 0 && (due === null || due > tomorrow) ? tomorrow : due;
    },

    async editCard(id, change, pictures = []) {
      const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
      if (!row) throw new Error(NO_CARD);
      const { edit } = readSides(row);
      // Tags can change also on a card whose text banki cannot edit.
      if (edit.front === null && edit.back === null && change.tags === undefined) throw new Error("banki cannot edit this kind of card yet.");
      // The note is written, so every card made from it shows the new text.
      const writes = (["front", "back"] as const).flatMap((side) => {
        const text = change[side];
        if (text === undefined) return [];
        if (edit[side] === null) throw new Error(`banki cannot edit the ${side} of this card yet.`);
        return [{ path: `$[${edit[side]}]`, text: cleanSide(side, text) }];
      });
      const set: { sql: string; params: SqlValue[] }[] = [];
      if (writes.length > 0) set.push({ sql: `fields = json_set(fields, ${writes.map(() => "?, ?").join(", ")})`, params: writes.flatMap((w) => [w.path, w.text]) });
      if (change.tags !== undefined) {
        const tags = JSON.stringify(await spellTags(store, parseTags(change.tags.join(" "))));
        if (tags !== JSON.stringify(parseTags((JSON.parse(row.tags) as string[]).join(" ")))) set.push({ sql: "tags = ?", params: [tags] });
      }
      if (set.length === 0) return toCard(row);
      await store.batch([
        ...pictureStatements(pictures, writes.map((w) => w.text)),
        {
          sql: `UPDATE note SET ${set.map((s) => s.sql).join(", ")}, mod = ? WHERE id = (SELECT note_id FROM card WHERE id = ?)`,
          params: [...set.flatMap((s) => s.params), clock.now(), id],
        },
      ]);
      await forgetNotesOf([id]);
      const [fresh] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
      if (!fresh) throw new Error(NO_CARD);
      return toCard(fresh);
    },

    // `modified_at` stays: it dates the progress, and pausing is not progress (see "Update it").
    async setPaused(cardIds, paused) {
      const to = paused ? 1 : 0;
      const rows = await store.all<{ id: number }>("UPDATE card SET suspended = ? WHERE suspended != ? AND id IN (SELECT value FROM json_each(?)) RETURNING id", [to, to, JSON.stringify(cardIds)]);
      return rows.map((r) => r.id).sort((a, b) => a - b);
    },

    cardHistory: (cardId) => cardHistory(store, cardId),

    async startAgain(cardIds) {
      const done = await startAgain(store, cardIds, clock.now());
      return { count: done.count, undo: () => done.undo().then(contentChanged) };
    },

    async unpauseAll(deckId) {
      const rows = await store.all<{ id: number }>(`WITH RECURSIVE ${subtree()} UPDATE card SET suspended = 0 WHERE suspended = 1 AND deck_id IN (SELECT id FROM tree) RETURNING id`, [deckId]);
      return rows.map((r) => r.id);
    },

    // An import and a restore can change any card.
    importApkg: (bytes, options = {}) => importer(bytes, options).finally(() => forget()),

    lookApkg: (bytes, options = {}) => importer(bytes, { ...options, look: true }),

    canUndoImport: (made) => canUndoImport(store, made),
    // A new card can take the id of a deleted one.
    undoImport: (made) => undoImport(store, made).finally(() => forget()),

    backup: () => backup.create(),
    async restore(bytes) {
      await backup.restore(bytes).finally(() => forget());
      // The backup brings its own choices.
      settings = await loadSettings(store);
    },
    exportApkg: (deckId) => exporter(deckId),

    media: (names) => readMedia(store, names),

    deckRows: (deckId) => deckRows(store, deckId),

    async sameFront(deckId, field, except) {
      // The words of a picture alone are none.
      const words = shownText(unwrapClozes(field)).trim().normalize("NFC");
      if (!words) return null;
      const { where, params } = await cardFilter(store, deckId);
      const ids = (await store.all<{ id: number }>(`SELECT card.id FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${where} ORDER BY card.id`, params)).map((r) => r.id);
      await readShown(ids);
      // The card you edit and the others of its note are not "another card".
      const own = new Set(except === undefined ? [] : (await store.all<{ id: number }>("SELECT id FROM card WHERE note_id = (SELECT note_id FROM card WHERE id = ?)", [except])).map((r) => r.id));
      const found = ids.find((id) => {
        const text = own.has(id) ? undefined : shown.get(id);
        return text !== undefined && text.slice(0, text.indexOf("\n")).trim() === words;
      });
      if (found !== undefined) return getCard(found);
      // A fill-the-blank card asks with its blank, so its text is compared whole. Anki too compares the first field.
      const blanked = await store.all<{ id: number; text: string }>(
        `SELECT card.id, json_extract(note.fields, '$[0]') AS text FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id
         WHERE ${where} AND note.kind = 'cloze' ORDER BY card.id`,
        params,
      );
      const same = blanked.find((r) => !own.has(r.id) && shownText(unwrapClozes(r.text)).trim().normalize("NFC") === words);
      return same ? getCard(same.id) : null;
    },

    previewReplace: (cardIds, replacement) => previewReplace(store, cardIds, replacement),

    async replaceText(cardIds, replacement) {
      const done = await replaceText(store, cardIds, replacement, clock.now());
      await forgetNotesOf(cardIds);
      return { cards: done.cards, undo: async () => { await done.undo(); await forgetNotesOf(cardIds); contentChanged(); } };
    },

    async deleteCard(id) {
      const gone = await move.deleteCards(store, [id]);
      if (gone.count === 0) throw new Error(NO_CARD);
      forget([id]);
      return {
        async undo() {
          const [back] = await gone.undo();
          forget([back]);
          const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [back]);
          if (!row) throw new Error("The card was not put back.");
          contentChanged();
          return toCard(row);
        },
      };
    },

    getSettings: async () => settings,

    async setSettings(change) {
      await saveSettings(store, change);
      settings = await loadSettings(store);
      return settings;
    },

    onContentChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    onMediaChange(listener) {
      mediaListeners.add(listener);
      return () => void mediaListeners.delete(listener);
    },
  };

  // Each of these tells the listeners when it is done. A rating and its Undo are not here, so they do not count.
  for (const name of CONTENT_WRITES) {
    const write = engine[name] as (...args: unknown[]) => Promise<unknown>;
    (engine as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      const result = await write(...args);
      contentChanged();
      return result;
    };
  }
  return engine;
}
