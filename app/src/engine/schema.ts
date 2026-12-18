import type { Store } from "./store";

/** Each item moves the database one version up. Never edit an old item: add a new one. */
const MIGRATIONS: string[] = [
  // Ids are banki's own integers. Anki's int64 ids (deck, note, card, review) are kept out for now.
  // The import ticket adds them as extra columns (for example `anki_id`), so a second import can match rows.
  `CREATE TABLE deck (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     emoji TEXT NOT NULL,
     cover TEXT NOT NULL CHECK (cover IN ('sun', 'mist', 'peach')),
     new_per_day INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  // A deleted deck keeps its row for an hour, so Undo can bring it back as it was. Then the engine drops the row.
  // Every table that points at a deck must use ON DELETE CASCADE, so that drop takes its rows too.
  // `live_deck` is the decks that are not deleted. A view copies the column list when it is made:
  // a later migration that adds a deck column must drop and make the view again.
  `ALTER TABLE deck ADD COLUMN deleted_at INTEGER;
   CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL`,
  // `state` and `due` are the schedule. Cards start 'new' with no due date; the scheduler ticket fills them in.
  // `due` is a UTC time in ms.
  `CREATE TABLE card (
     id INTEGER PRIMARY KEY,
     deck_id INTEGER NOT NULL REFERENCES deck (id) ON DELETE CASCADE,
     front TEXT NOT NULL,
     back TEXT NOT NULL,
     state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'learning', 'review', 'relearning')),
     due INTEGER,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX card_deck ON card (deck_id, id)`,
];

export async function migrate(store: Store): Promise<void> {
  const [row] = await store.all<{ user_version: number }>("PRAGMA user_version");
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    await store.run("BEGIN");
    try {
      await store.run(MIGRATIONS[v]);
      await store.run(`PRAGMA user_version = ${v + 1}`);
      await store.run("COMMIT");
    } catch (e) {
      await store.run("ROLLBACK");
      throw e;
    }
  }
}
