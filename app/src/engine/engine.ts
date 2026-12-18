import { migrate } from "./schema";
import type { SqlValue, Store } from "./store";

export type Clock = { now(): number };

export type CoverId = "sun" | "mist" | "peach";

export type EmojiId = "🇳🇴" | "🌍" | "🐹" | "📚" | "🧠" | "🎸" | "🍜" | "🔭";

export type Deck = {
  id: number;
  name: string;
  emoji: EmojiId;
  cover: CoverId;
  newPerDay: number;
  createdAt: number;
  /** Cards in the deck. Always 0 until cards exist. */
  cards: number;
  /** Cards due today. Always 0 until cards exist. */
  due: number;
  /** New cards allowed today. Always 0 until cards exist. */
  new: number;
};

export interface Engine {
  createDeck(name: string): Promise<Deck>;
  listDecks(): Promise<Deck[]>;
  renameDeck(id: number, name: string): Promise<Deck>;
  setCover(id: number, cover: { cover: CoverId; emoji: EmojiId }): Promise<Deck>;
  /** A whole number, 0 or more. */
  setNewPerDay(id: number, count: number): Promise<Deck>;
  /** Hides the deck. `undeleteDeck` brings it back as it was. A deleted deck goes for good when the engine starts an hour or more after the delete. */
  deleteDeck(id: number): Promise<Deck>;
  undeleteDeck(id: number): Promise<Deck>;
}

/** Built-in drawings. */
export const COVERS: CoverId[] = ["sun", "mist", "peach"];
/** Built-in emoji. */
export const EMOJI: EmojiId[] = ["🇳🇴", "🌍", "🐹", "📚", "🧠", "🎸", "🍜", "🔭"];
const DEFAULT_EMOJI: EmojiId = "📚";
const MAX_NAME = 100;
const DEFAULT_NEW_PER_DAY = 10;

type DeckRow = { id: number; name: string; emoji: EmojiId; cover: CoverId; new_per_day: number; created_at: number };

const toDeck = (r: DeckRow): Deck => ({
  id: r.id,
  name: r.name,
  emoji: r.emoji,
  cover: r.cover,
  newPerDay: r.new_per_day,
  createdAt: r.created_at,
  cards: 0,
  due: 0,
  new: 0,
});

/** SQL that picks the next cover from the number of decks, so one INSERT does the whole job. */
const NEXT_COVER = `CASE (SELECT COUNT(*) FROM live_deck) % ${COVERS.length} ${COVERS.map((c, i) => `WHEN ${i} THEN '${c}'`).join(" ")} END`;

const NO_DECK = "There is no deck with that id.";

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
export async function createEngine({ store, clock }: { store: Store; clock: Clock }): Promise<Engine> {
  await migrate(store);
  await store.run("DELETE FROM deck WHERE deleted_at < ?", [clock.now() - UNDO_MS]);

  /** Change a live deck and give it back. `set` is the SQL after SET, with `?` for each of `params`. */
  const updateDeck = async (id: number, set: string, params: SqlValue[]) =>
    one(await store.all<DeckRow>(`UPDATE deck SET ${set} WHERE id = ? AND deleted_at IS NULL RETURNING *`, [...params, id]));

  return {
    async createDeck(rawName) {
      const name = cleanName(rawName);
      // One statement: two decks made at the same time cannot mix up their rows.
      const [row] = await store.all<DeckRow>(
        `INSERT INTO deck (name, emoji, cover, new_per_day, created_at)
         VALUES (?, ?, ${NEXT_COVER}, ?, ?) RETURNING *`,
        [name, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY, clock.now()],
      );
      if (!row) throw new Error("The deck was not saved.");
      return toDeck(row);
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

    deleteDeck: async (id) =>
      one(await store.all<DeckRow>("UPDATE deck SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING *", [clock.now(), id])),

    async undeleteDeck(id) {
      const rows = await store.all<DeckRow>("UPDATE deck SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL RETURNING *", [id]);
      if (!rows[0]) throw new Error("That deck was not deleted.");
      return toDeck(rows[0]);
    },

    async listDecks() {
      const rows = await store.all<DeckRow>("SELECT * FROM live_deck ORDER BY created_at, id");
      return rows.map(toDeck);
    },
  };
}
