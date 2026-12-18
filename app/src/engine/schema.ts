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
  // A deleted deck keeps its row until the next start, so Undo can bring it back as it was.
  `ALTER TABLE deck ADD COLUMN deleted_at INTEGER`,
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
