/**
 * Decks in IndexedDB on an origin that has OPFS. An older banki put a second tab there, and a browser that gets OPFS
 * later leaves its decks there. banki reads OPFS, so without this nobody would see them again.
 * Nothing here deletes: a tab with the older banki may still write to IndexedDB.
 */
import { makeBackup } from "../engine/backup";
import { migrate } from "../engine/schema";
import type { FileStore, Store } from "../engine/store";

/** Old decks that banki keeps apart from the ones it shows. */
export interface Stray {
  /** A backup file of them. */
  file(): Promise<Uint8Array>;
  /** The user has the file: do not ask again, until these decks change. */
  saved(): Promise<void>;
}

type Context = {
  /** The store banki uses. */
  main: Store;
  /** The IndexedDB store. */
  stray: Store;
  openFile: (file?: Uint8Array) => Promise<FileStore>;
  checkRoom?: (size: number) => Promise<void>;
};

const has = async (store: Store, sql: string) => (await store.all(sql)).length > 0;

/** What the old decks hold, in short. A change to them changes it. */
const MARK = `SELECT (SELECT COUNT(*) FROM deck) || ' ' || (SELECT COUNT(*) FROM card) || ' ' || (SELECT COUNT(*) FROM review) || ' ' || (SELECT IFNULL(MAX(mod), 0) FROM note) AS mark`;

/**
 * Run at each start. With no decks in `main`, the old ones are copied there. With decks in both, nothing changes and
 * the answer says so. null: there is nothing to tell the user. A mark in the old database records what was copied or
 * saved, so it does not come back after the user deletes it.
 */
export async function adoptStray({ main, stray, openFile, checkRoom }: Context): Promise<Stray | null> {
  if (!(await has(stray, "SELECT 1 FROM sqlite_master WHERE name = 'deck'"))) return null;
  await migrate(stray);
  if (!(await has(stray, "SELECT 1 FROM live_deck LIMIT 1"))) return null;

  await stray.run("CREATE TABLE IF NOT EXISTS stray_seen (mark TEXT NOT NULL)");
  const [{ mark }] = await stray.all<{ mark: string }>(MARK);
  if (await has(stray, "SELECT 1 FROM stray_seen WHERE mark = (" + MARK + ")")) return null;
  const saved = () => stray.run("INSERT INTO stray_seen (mark) VALUES (?)", [mark]);

  const file = () => makeBackup({ store: stray, openFile }).create();
  try {
    await migrate(main);
    if (!(await has(main, "SELECT 1 FROM deck LIMIT 1"))) {
      // A restore is one transaction: `main` gets every deck or none.
      await makeBackup({ store: main, openFile, checkRoom }).restore(await file());
      await saved();
      return null;
    }
  } catch (e) {
    console.warn("banki: the decks in IndexedDB were not copied.", e);
  }
  return { file, saved };
}
