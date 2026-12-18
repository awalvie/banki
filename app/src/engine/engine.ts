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

/** Start the engine on a store. Pure TypeScript: the store and the clock come from outside. */
export async function createEngine({ store, clock }: { store: Store; clock: Clock }): Promise<Engine> {
  await migrate(store);

  const get = async (id: number) => {
    const [row] = await store.all<DeckRow>("SELECT * FROM deck WHERE id = ?", [id]);
    return toDeck(row);
  };

  return {
    async createDeck(rawName) {
      const name = rawName.trim();
      if (!name) throw new Error("A deck needs a name.");
      const [{ n }] = await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM deck");
      await store.run(
        "INSERT INTO deck (name, emoji, cover, new_per_day, created_at) VALUES (?, ?, ?, ?, ?)",
        [name, DEFAULT_EMOJI, COVERS[n % COVERS.length], DEFAULT_NEW_PER_DAY, clock.now()],
      );
      const [{ id }] = await store.all<{ id: number }>("SELECT last_insert_rowid() AS id");
      return get(id);
    },

    async listDecks() {
      const rows = await store.all<DeckRow>("SELECT * FROM deck ORDER BY created_at, id");
      return rows.map(toDeck);
    },
  };
}
