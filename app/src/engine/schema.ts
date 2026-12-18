import type { Store } from "./store";

/** Each item moves the database one version up. Never edit an old item: add a new one. */
const MIGRATIONS: string[] = [
  `CREATE TABLE deck (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     emoji TEXT NOT NULL,
     cover TEXT NOT NULL,
     new_per_day INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   )`,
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
