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
  /** Cards due today. Always 0 until cards exist. */
  due: number;
  /** New cards allowed today. Always 0 until cards exist. */
  new: number;
};

export interface Engine {
  createDeck(name: string): Promise<Deck>;
  listDecks(): Promise<Deck[]>;
}

const COVERS: CoverId[] = ["sun", "mist", "peach"];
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
  due: 0,
  new: 0,
});

/** SQL that picks the next cover from the number of decks, so one INSERT does the whole job. */
const NEXT_COVER = `CASE (SELECT COUNT(*) FROM deck) % ${COVERS.length} ${COVERS.map((c, i) => `WHEN ${i} THEN '${c}'`).join(" ")} END`;

/** Start the engine. Pure TypeScript: the store and the clock come from outside. */
export async function createEngine({ store, clock }: { store: Store; clock: Clock }): Promise<Engine> {
  await migrate(store);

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

    async listDecks() {
      const rows = await store.all<DeckRow>("SELECT * FROM deck ORDER BY created_at, id");
      return rows.map(toDeck);
    },
  };
}
