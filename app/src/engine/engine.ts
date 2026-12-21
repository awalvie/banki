import { uuid } from "./crypto";
import { clozeLayout, revealCloze, unwrapClozes } from "./cloze";
import type { Backup } from "./backup";
import type { Exporter } from "./export/export-apkg";
import { deckCounts, createReviews, newToday, type Run } from "./review";
import { createScheduler, type Rating } from "./schedule";
import type { ImportOptions, ImportResult, Importer } from "./import/types";
import { purgeStatements, readMedia, type MediaFile } from "./media";
import { canEdit, type CardKind } from "./card-kind";
import { putCardBack } from "./put-card-back";
import { migrate } from "./schema";
import { ancestors, subtree } from "./tree-sql";
import type { SqlValue, Store } from "./store";

export type Clock = { now(): number };

export type { Run } from "./review";
export type { Rating } from "./schedule";
export type { MediaFile } from "./media";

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
  createdAt: number;
  /** All cards in the deck. A parent counts its sub-decks too, in this and the three counts below. */
  cards: number;
  /** Cards due today: reviews due before the day ends (4 am), learning cards due soon. Paused cards are left out. */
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
  /** What banki can do with the card: "basic" and "reversed" show and edit, "cloze" shows only, "other" is kept but not shown. */
  kind: CardKind;
  /** The card is paused (Anki: suspended). It stays out of review. */
  paused: boolean;
};

export type CardText = { front: string; back: string };

/** Which cards to keep. `paused`: only the paused ones. */
export type CardFilter = { paused?: boolean };

/** A page of cards: the ones after card `after`, at most `limit`. */
export type CardPage = CardFilter & { after?: number; limit?: number };

/** A card that was just deleted. `undo` puts it back exactly as it was. */
export type DeletedCard = { undo(): Promise<Card> };

export interface Engine {
  createDeck(name: string): Promise<DeckNode>;
  /** The top decks, each with its `children`. A parent's counts include its sub-decks. */
  listDecks(): Promise<DeckNode[]>;
  renameDeck(id: number, name: string): Promise<Deck>;
  setCover(id: number, cover: { cover: CoverId; emoji: EmojiId }): Promise<Deck>;
  /** A whole number, 0 or more. */
  setNewPerDay(id: number, count: number): Promise<Deck>;
  /** Hides the deck and its sub-decks. `undeleteDeck` brings them back as they were. A deleted deck goes for good when the engine starts an hour or more after the delete. */
  deleteDeck(id: number): Promise<Deck>;
  undeleteDeck(id: number): Promise<Deck>;
  addCard(deckId: number, text: CardText): Promise<Card>;
  getCard(id: number): Promise<Card | null>;
  /** The cards of one deck and its sub-decks, oldest first. `query` keeps cards whose front or back holds that text. */
  listCards(deckId: number, query?: string, page?: CardPage): Promise<Card[]>;
  /** How many cards `listCards` would find with no page. */
  countCards(deckId: number, query?: string, filter?: CardFilter): Promise<number>;
  /** Pause or unpause these cards. A paused card stays out of review. Its schedule does not change, and its partner from the same note does not either. */
  setPaused(cardIds: number[], paused: boolean): Promise<void>;
  /** Unpause every paused card of a deck and its sub-decks. Gives their ids, so it can be taken back. */
  unpauseAll(deckId: number): Promise<number[]>;
  /** When the next card of the deck and its sub-decks comes due after now (ms), or null when none will. A paused or new card never does. */
  nextDue(deckId: number): Promise<number | null>;
  /** Change the text only. A field that is left out stays as stored. The schedule stays. A linked card (two-way) changes all the cards of its note. */
  editCard(id: number, text: Partial<CardText>): Promise<Card>;
  deleteCard(id: number): Promise<DeletedCard>;
  /** The stored files with these names, as card text names them. A name that is not stored is left out. */
  media(names: string[]): Promise<Map<string, MediaFile>>;
  /** Review the cards of a deck that are due today, then today's new cards. Every rating is saved at once. */
  startRun(deckId: number): Promise<Run>;
  /** Review the next `count` new cards of a deck, past today's limit. */
  studyMore(deckId: number, count: number): Promise<Run>;
  /**
   * Import an Anki package (.apkg or .colpkg). All or nothing: a cancel or an error leaves no data.
   * Throws `NotAnAnkiDeck`, `BrokenFile`, `TooLarge`, `TooOld`, `AlreadyHere` (unless `ifHere` says what to do), `OutOfRoom`, `StorageBlocked`, or the signal's abort error.
   */
  importApkg(bytes: Uint8Array, options?: ImportOptions): Promise<ImportResult>;
  /** One file with every deck, card, review row and file of media. See `Backup`. */
  backup(): Promise<Uint8Array>;
  /** A deck with its sub-decks, cards, progress, review rows and media as an Anki package (.apkg, new format). Throws `DeckNotFound`. */
  exportApkg(deckId: number): Promise<Uint8Array>;
  /** Replaces all data with a backup, all or nothing. Throws `NotABackup`, `BackupTooNew`, `BrokenBackup`, `OutOfRoom`, `StorageBlocked`. */
  restore(bytes: Uint8Array): Promise<void>;
  /** Calls `listener` after every write that adds, edits or deletes decks or cards (also Undo of a delete, import and restore), but not after a rating. Gives back a function that stops it. */
  onContentChange(listener: () => void): () => void;
}

/** The writes that change decks or cards. A review rating is not one. */
const CONTENT_WRITES = ["createDeck", "renameDeck", "setCover", "setNewPerDay", "deleteDeck", "undeleteDeck", "addCard", "editCard", "setPaused", "unpauseAll", "deleteCard", "importApkg", "restore"] as const;

/** Built-in drawings. */
export const COVERS: CoverId[] = ["sun", "mist", "peach"];
/** Built-in emoji. */
export const EMOJI: EmojiId[] = ["🇳🇴", "🌍", "🐹", "📚", "🧠", "🎸", "🍜", "🔭"];
export const DEFAULT_EMOJI: EmojiId = "📚";
/** Longest deck name. The name fields stop at it. */
export const MAX_NAME = 100;
export const DEFAULT_NEW_PER_DAY = 10;

type DeckRow = { id: number; name: string; parent_id: number | null; emoji: EmojiId; cover: CoverId; new_per_day: number; created_at: number };
type DeckCountRow = DeckRow & { card_count: number; due_count: number; new_available: number; introduced: number };
type CardRow = {
  id: number;
  deck_id: number;
  ord: number;
  state: CardState;
  due: number | null;
  suspended: number;
  created_at: number;
  kind: CardKind;
  fields: string;
  field_names: string;
  /** The front and back template of a cloze note's type. null for any other note. */
  cloze_front: string | null;
  cloze_back: string | null;
  siblings: number;
};

const toDeck = (r: DeckRow & Partial<DeckCountRow>): Deck => ({
  id: r.id,
  name: r.name,
  parentId: r.parent_id,
  emoji: r.emoji,
  cover: r.cover,
  newPerDay: r.new_per_day,
  createdAt: r.created_at,
  cards: r.card_count ?? 0,
  due: r.due_count ?? 0,
  new: newToday(r.new_per_day, r.introduced ?? 0, r.new_available ?? 0),
  newAvailable: r.new_available ?? 0,
});

/** A cloze card: the sentence with its blank, and the sentence with the answer, then the note's extra fields. Card N has cloze N+1. */
const clozeText = (r: CardRow, fields: string[]): CardText => {
  const { text, extras } = clozeLayout(r.cloze_front ?? "", r.cloze_back ?? "", JSON.parse(r.field_names));
  const more = extras.map((at) => (fields[at] ?? "").trim()).filter((f) => f !== "");
  return {
    front: revealCloze(fields[text] ?? "", r.ord + 1, true),
    back: revealCloze(fields[text] ?? "", r.ord + 1, false) + more.map((f) => `<div class="cloze-extra">${f}</div>`).join(""),
  };
};

/** The first field with words, as plain text with no tags (an image is not text), for a card banki cannot show. */
const plainText = (fields: string[]): CardText => ({
  front: fields.map((f) => unwrapClozes(f).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).find((f) => f !== "") ?? "",
  back: "",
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
      deck.due += child.due;
      deck.new += child.new;
      deck.newAvailable += child.newAvailable;
    }
  };
  top.forEach(add);
  return top;
};

/** Front and back come from the note's fields. Card 1 of a two-way note shows them the other way round. */
const toCard = (r: CardRow): Card => {
  const fields: string[] = JSON.parse(r.fields);
  const swapped = r.kind === "reversed" && r.ord === 1;
  const text: CardText =
    r.kind === "cloze" ? clozeText(r, fields)
    : r.kind === "other" ? plainText(fields)
    : { front: (swapped ? fields[1] : fields[0]) ?? "", back: (swapped ? fields[0] : fields[1]) ?? "" };
  return {
    id: r.id,
    deckId: r.deck_id,
    ...text,
    kind: r.kind,
    state: r.state,
    due: r.due,
    createdAt: r.created_at,
    linked: r.siblings > 1,
    paused: r.suspended === 1,
  };
};

/** A card with its note's kind and fields. Only cards in a deck that is not deleted. */
const CARD_SQL = `SELECT card.id, card.deck_id, card.ord, card.state, card.due, card.created_at, card.suspended, note.kind, note.fields, note.field_names,
    CASE WHEN note.kind = 'cloze' THEN json_extract(note.source, '$.templates[0].front') END AS cloze_front,
    CASE WHEN note.kind = 'cloze' THEN json_extract(note.source, '$.templates[0].back') END AS cloze_back,
    (SELECT COUNT(*) FROM card sibling WHERE sibling.note_id = card.note_id) AS siblings
  FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id`;


/** The decks that are `deckId` and the live decks below it, as a subquery. */
const IN_TREE = `card.deck_id IN (WITH RECURSIVE ${subtree()} SELECT id FROM tree)`;

/** The WHERE for the cards of a deck and its sub-decks that hold `query` in the front or the back. Case does not matter. */
const cardFilter = (deckId: number, query: string, { paused }: CardFilter = {}): { where: string; params: SqlValue[] } => {
  const scope = paused ? `${IN_TREE} AND card.suspended = 1` : IN_TREE;
  const needle = query.trim().toLowerCase();
  if (!needle) return { where: scope, params: [deckId] };
  // A field is HTML: "<" may be stored as "&lt;". Look for the text as typed and as escaped.
  const needles = [...new Set([needle, needle.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")])];
  const holds = needles.flatMap(() => [0, 1].map((i) => `instr(fold(json_extract(note.fields, '$[${i}]')), ?) > 0`));
  return { where: `${scope} AND (${holds.join(" OR ")})`, params: [deckId, ...needles.flatMap((n) => [n, n])] };
};

const cleanSide = (side: "front" | "back", raw: string): string => {
  const text = raw.trim();
  if (!text) throw new Error(`A card needs a ${side}.`);
  return text;
};

const cleanText = ({ front, back }: CardText): CardText => ({ front: cleanSide("front", front), back: cleanSide("back", back) });

/** SQL that picks the next cover from the number of decks, so one INSERT does the whole job. */
const NEXT_COVER = `CASE (SELECT COUNT(*) FROM live_deck) % ${COVERS.length} ${COVERS.map((c, i) => `WHEN ${i} THEN '${c}'`).join(" ")} END`;

const NO_DECK = "There is no deck with that id.";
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
  await store.batch(await purgeStatements(store, clock.now() - UNDO_MS));

  /** Write a note and a card in one statement (see `card_in` in the schema). */
  const insertCard = (v: Record<string, SqlValue>) =>
    store.run(`INSERT INTO card_in (${Object.keys(v).join(", ")}) VALUES (${Object.keys(v).map(() => "?").join(", ")})`, Object.values(v));

  /** Change a live deck and give it back. `set` is the SQL after SET, with `?` for each of `params`. */
  const updateDeck = async (id: number, set: string, params: SqlValue[]) =>
    one(await store.all<DeckRow>(`UPDATE deck SET ${set} WHERE id = ? AND deleted_at IS NULL RETURNING *`, [...params, id]));

  const getCard = async (id: number) => {
    const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
    return row ? toCard(row) : null;
  };
  const reviews = createReviews({ store, clock, scheduler: await createScheduler(), getCard });

  const listeners = new Set<() => void>();
  const contentChanged = () => listeners.forEach((l) => l());

  const engine: Engine = {
    startRun: reviews.startRun,
    studyMore: reviews.studyMore,

    async createDeck(rawName) {
      const name = cleanName(rawName);
      // One statement: two decks made at the same time cannot mix up their rows.
      const [row] = await store.all<DeckRow>(
        `INSERT INTO deck (name, emoji, cover, new_per_day, created_at)
         VALUES (?, ?, ${NEXT_COVER}, ?, ?) RETURNING *`,
        [name, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY, clock.now()],
      );
      if (!row) throw new Error("The deck was not saved.");
      return { ...toDeck(row), children: [] };
    },

    renameDeck: async (id, name) => updateDeck(id, "name = ?", [cleanName(name)]),

    async setCover(id, { cover, emoji }) {
      if (!COVERS.includes(cover)) throw new Error("That cover drawing is not built in.");
      if (!EMOJI.includes(emoji)) throw new Error("That emoji is not built in.");
      return updateDeck(id, "cover = ?, emoji = ?", [cover, emoji]);
    },

    async setNewPerDay(id, count) {
      if (!Number.isInteger(count) || count < 0) throw new Error("New cards a day must be a whole number, 0 or more.");
      return updateDeck(id, "new_per_day = ?", [count]);
    },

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
      const counts = deckCounts(clock.now());
      return toTree(await store.all<DeckCountRow>(
        `SELECT deck.*, (SELECT COUNT(*) FROM card WHERE card.deck_id = deck.id) AS card_count, ${counts.sql}
         FROM live_deck AS deck ORDER BY created_at, id`,
        counts.params,
      ));
    },

    async addCard(deckId, rawText) {
      const { front, back } = cleanText(rawText);
      const guid = uuid();
      const now = clock.now();
      await insertCard({
        guid, kind: "basic", fields: JSON.stringify([front, back]), field_names: JSON.stringify(["Front", "Back"]), tags: "[]",
        mod: now, source: null, note_id: null, card_id: null, deck_id: deckId, ord: 0, state: "new", due: null, created_at: now,
      });
      const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.note_id = (SELECT id FROM note WHERE guid = ?)`, [guid]);
      if (!row) throw new Error("The card was not saved.");
      return toCard(row);
    },

    getCard,

    async listCards(deckId, query = "", { after = 0, limit = -1, ...filter } = {}) {
      const { where, params } = cardFilter(deckId, query, filter);
      const rows = await store.all<CardRow>(`${CARD_SQL} WHERE ${where} AND card.id > ? ORDER BY card.id LIMIT ?`, [...params, after, limit]);
      return rows.map(toCard);
    },

    async countCards(deckId, query = "", filter) {
      const { where, params } = cardFilter(deckId, query, filter);
      const [row] = await store.all<{ n: number }>(`SELECT COUNT(*) AS n FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id WHERE ${where}`, params);
      return row.n;
    },

    async nextDue(deckId) {
      const [row] = await store.all<{ due: number | null }>(
        `SELECT MIN(card.due) AS due FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE ${IN_TREE} AND card.suspended = 0 AND card.state != 'new' AND card.due > ?`,
        [deckId, clock.now()],
      );
      return row?.due ?? null;
    },

    async editCard(id, rawText) {
      const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
      if (!row) throw new Error(NO_CARD);
      if (!canEdit(row)) throw new Error("banki cannot edit this kind of card yet.");
      // The note is written, so every card made from it shows the new text.
      const swapped = row.kind === "reversed" && row.ord === 1;
      const writes = (["front", "back"] as const).flatMap((side) => {
        const text = rawText[side];
        return text === undefined ? [] : [{ path: (side === "front") !== swapped ? "$[0]" : "$[1]", text: cleanSide(side, text) }];
      });
      if (writes.length === 0) return toCard(row);
      const changed = await store.all<{ id: number }>(
        `UPDATE note SET fields = json_set(fields, ${writes.map(() => "?, ?").join(", ")}), mod = ? WHERE id = (SELECT note_id FROM card WHERE id = ?) RETURNING id`,
        [...writes.flatMap((w) => [w.path, w.text]), clock.now(), id],
      );
      if (!changed[0]) throw new Error(NO_CARD);
      const [fresh] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [id]);
      return toCard(fresh);
    },

    // `modified_at` stays: it dates the progress, and pausing is not progress (see "Update it").
    async setPaused(cardIds, paused) {
      await store.run("UPDATE card SET suspended = ? WHERE id IN (SELECT value FROM json_each(?))", [paused ? 1 : 0, JSON.stringify(cardIds)]);
    },

    async unpauseAll(deckId) {
      const rows = await store.all<{ id: number }>(`WITH RECURSIVE ${subtree()} UPDATE card SET suspended = 0 WHERE suspended = 1 AND deck_id IN (SELECT id FROM tree) RETURNING id`, [deckId]);
      return rows.map((r) => r.id);
    },

    importApkg: (bytes, options = {}) => importer(bytes, options),

    backup: () => backup.create(),
    restore: (bytes) => backup.restore(bytes),
    exportApkg: (deckId) => exporter(deckId),

    media: (names) => readMedia(store, names),

    async deleteCard(id) {
      // Every column of the card, its note and its review rows, so Undo puts back exactly what was there.
      const [card] = await store.all<Record<string, SqlValue>>("SELECT card.* FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE card.id = ?", [id]);
      if (!card) throw new Error(NO_CARD);
      const [note] = await store.all<Record<string, SqlValue>>("SELECT * FROM note WHERE id = ?", [card.note_id]);
      const reviews = await store.all<Record<string, SqlValue>>("SELECT * FROM review WHERE card_id = ?", [id]);
      // A trigger removes the note when this was its last card, and the reviews go with the card.
      const gone = await store.all<{ id: number }>("DELETE FROM card WHERE id = ? RETURNING id", [id]);
      if (!gone[0]) throw new Error(NO_CARD);
      return {
        async undo() {
          if (!(await store.all("SELECT 1 FROM live_deck WHERE id = ?", [card.deck_id])).length) throw new Error(NO_DECK);
          const back = await putCardBack(store, card, note, reviews);
          const [row] = await store.all<CardRow>(`${CARD_SQL} WHERE card.id = ?`, [back]);
          if (!row) throw new Error("The card was not put back.");
          contentChanged();
          return toCard(row);
        },
      };
    },

    onContentChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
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
