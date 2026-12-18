import { migrate } from "./schema";
import type { Store } from "./store";

export type Clock = { now(): number };

export type CoverId = "sun" | "mist" | "peach";

export type Deck = {
  id: number;
  name: string;
  emoji: string;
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
  setCover(id: number, cover: { cover: CoverId; emoji: string }): Promise<Deck>;
  /** A whole number, 0 or more. */
  setNewPerDay(id: number, count: number): Promise<Deck>;
  /** Hides the deck. `undeleteDeck` brings it back as it was. A deleted deck goes for good when the engine next starts. */
  deleteDeck(id: number): Promise<void>;
  undeleteDeck(id: number): Promise<Deck>;
}

/** Built-in drawings. */
export const COVERS: CoverId[] = ["sun", "mist", "peach"];
/** Built-in emoji, each with the label a screen reader says. */
export const EMOJI: { emoji: string; label: string }[] = [
  { emoji: "🇳🇴", label: "Norway" },
  { emoji: "🌍", label: "World" },
  { emoji: "🐹", label: "Hamster" },
  { emoji: "📚", label: "Books" },
  { emoji: "🧠", label: "Brain" },
  { emoji: "🎸", label: "Guitar" },
  { emoji: "🍜", label: "Noodles" },
  { emoji: "🔭", label: "Telescope" },
];
const DEFAULT_EMOJI = "📚";
const DEFAULT_NEW_PER_DAY = 10;

type DeckRow = { id: number; name: string; emoji: string; cover: CoverId; new_per_day: number; created_at: number };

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
const NEXT_COVER = `CASE (SELECT COUNT(*) FROM deck) % ${COVERS.length} ${COVERS.map((c, i) => `WHEN ${i} THEN '${c}'`).join(" ")} END`;

const NO_DECK = "There is no deck with that id.";

const one = (rows: DeckRow[]): Deck => {
  if (!rows[0]) throw new Error(NO_DECK);
  return toDeck(rows[0]);
};

/** Start the engine. Pure TypeScript: the store and the clock come from outside. */
export async function createEngine({ store, clock }: { store: Store; clock: Clock }): Promise<Engine> {
  await migrate(store);
  // Decks deleted in an earlier run can no longer be undone.
  await store.run("DELETE FROM deck WHERE deleted_at IS NOT NULL");

  return {
    async createDeck(rawName) {
      const name = rawName.trim();
      if (!name) throw new Error("A deck needs a name.");
      // One statement: two decks made at the same time cannot mix up their rows.
      const [row] = await store.all<DeckRow>(
        `INSERT INTO deck (name, emoji, cover, new_per_day, created_at)
         VALUES (?, ?, ${NEXT_COVER}, ?, ?) RETURNING *`,
        [name, DEFAULT_EMOJI, DEFAULT_NEW_PER_DAY, clock.now()],
      );
      if (!row) throw new Error("The deck was not saved.");
      return toDeck(row);
    },

    async renameDeck(id, rawName) {
      const name = rawName.trim();
      if (!name) throw new Error("A deck needs a name.");
      return one(await store.all<DeckRow>("UPDATE deck SET name = ? WHERE id = ? AND deleted_at IS NULL RETURNING *", [name, id]));
    },

    async setCover(id, { cover, emoji }) {
      if (!COVERS.includes(cover)) throw new Error("That cover drawing is not built in.");
      if (!EMOJI.some((e) => e.emoji === emoji)) throw new Error("That emoji is not built in.");
      return one(
        await store.all<DeckRow>("UPDATE deck SET cover = ?, emoji = ? WHERE id = ? AND deleted_at IS NULL RETURNING *", [cover, emoji, id]),
      );
    },

    async setNewPerDay(id, count) {
      if (!Number.isInteger(count) || count < 0) throw new Error("New cards a day must be a whole number, 0 or more.");
      return one(
        await store.all<DeckRow>("UPDATE deck SET new_per_day = ? WHERE id = ? AND deleted_at IS NULL RETURNING *", [count, id]),
      );
    },

    async deleteDeck(id) {
      const rows = await store.all("UPDATE deck SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING id", [clock.now(), id]);
      if (!rows.length) throw new Error(NO_DECK);
    },

    async undeleteDeck(id) {
      const rows = await store.all<DeckRow>("UPDATE deck SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL RETURNING *", [id]);
      if (!rows[0]) throw new Error("That deck was not deleted.");
      return toDeck(rows[0]);
    },

    async listDecks() {
      const rows = await store.all<DeckRow>("SELECT * FROM deck WHERE deleted_at IS NULL ORDER BY created_at, id");
      return rows.map(toDeck);
    },
  };
}
