import { File } from "expo-file-system";
import { defaultDatabaseDirectory, deserializeDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import { OutOfRoom, type FileStore, type SqlValue, type Statement } from "../../app/src/engine/store";

/** The part of expo-sqlite's database that the store uses, so a test can stand in for it. */
export type ExpoDb = Pick<SQLiteDatabase, "execAsync" | "runAsync" | "getAllAsync" | "closeAsync" | "serializeAsync">;

const SQLITE_FULL = 13;

/** A full disk becomes `OutOfRoom`. Any other error comes back as it was. */
const named = (e: unknown): unknown => {
  // expo-sqlite throws a message with SQLite's text. Other engines add a numeric `errcode` (Node's SQLite does).
  const code = (e as { errcode?: unknown } | null)?.errcode;
  if (typeof code === "number" && (code & 0xff) === SQLITE_FULL) return new OutOfRoom();
  if (e instanceof Error && /database or disk is full/i.test(e.message)) return new OutOfRoom();
  return e;
};

/**
 * The engine's `Store` on expo-sqlite. One connection runs one statement at a time, so calls wait in line, and a
 * batch takes one place in the line. It uses BEGIN and COMMIT on this connection, not `withExclusiveTransactionAsync`:
 * that opens a second connection, and the engine's foreign keys and triggers need the settings of this one.
 */
export async function expoStore(db: ExpoDb): Promise<FileStore> {
  let line: Promise<unknown> = Promise.resolve();
  const queue = <T>(work: () => Promise<T>): Promise<T> => {
    const result = line.then(work).catch((e) => {
      throw named(e);
    });
    line = result.catch(() => undefined);
    return result;
  };

  const all = <T>(sql: string, params: SqlValue[] = []) => db.getAllAsync<T>(sql, params);
  // `execAsync` takes more than one statement (a migration holds some). It takes no parameters.
  const run = async (sql: string, params?: SqlValue[]) => {
    if (params?.length) await db.runAsync(sql, params);
    else await db.execAsync(sql);
  };

  await db.execAsync("PRAGMA foreign_keys = ON");

  return {
    run: (sql, params) => queue(() => run(sql, params)),
    all: <T>(sql: string, params?: SqlValue[]) => queue(() => all<T>(sql, params)),
    batch: (statements: Statement[]) =>
      queue(async () => {
        await db.execAsync("BEGIN");
        try {
          for (const s of statements) await run(s.sql, s.params);
          await db.execAsync("COMMIT");
        } catch (e) {
          // SQLite may have rolled back already (a full disk does), so a failed ROLLBACK must not hide the first error.
          await db.execAsync("ROLLBACK").catch(() => undefined);
          throw e;
        }
      }),
    close: async () => {
      await line;
      await db.closeAsync();
    },
    file: () => queue(() => db.serializeAsync()),
  };
}

const DATABASE = "banki.db";

/** The app's own database: one SQLite file in the app's storage. */
export async function openAppStore(): Promise<FileStore> {
  const db = await openDatabaseAsync(DATABASE);
  try {
    await db.execAsync("PRAGMA journal_mode = WAL");
    return await expoStore(db);
  } catch (e) {
    // A file that cannot be read must not stay open: a restore moves it away.
    await db.closeAsync().catch(() => undefined);
    throw e;
  }
}

/** The database file and the two files SQLite keeps next to it. */
const appFiles = (suffix: string) => ["", "-wal", "-shm"].map((end) => new File(`file://${defaultDatabaseDirectory}`, `${DATABASE}${end}${suffix}`));

const move = (from: string, to: string) => {
  const targets = appFiles(to);
  appFiles(from).forEach((file, i) => {
    if (targets[i]!.exists) targets[i]!.delete();
    if (file.exists) file.moveSync(targets[i]!);
  });
};

/** Moves a database that cannot be opened out of the way, so a new one can be made. It is kept until the restore has worked. */
export const setAsideAppStore = () => move("", ".broken");
export const bringBackAppStore = () => move(".broken", "");
export const dropSetAsideAppStore = () => appFiles(".broken").forEach((f) => f.exists && f.delete());

/** How to get a database: from bytes, or empty in memory. The phone uses expo-sqlite; a test uses Node's SQLite. */
export type Driver = {
  deserialize(bytes: Uint8Array): Promise<ExpoDb>;
  memory(): Promise<ExpoDb>;
};

/**
 * Newer Anki files name a collation, `unicase`, on columns of tables that have no rowid. SQLite 3.53 (the one in
 * expo-sqlite) cannot plan any query on such a table without that collation ("no query solution"), and a phone
 * cannot add a collation. We only read the file, so the collation can go: drop the indexes on those tables, take
 * the word from the table SQL, and open the file again so SQLite reads the new schema. Returns true when it changed the file.
 */
async function dropUnicase(db: ExpoDb): Promise<boolean> {
  const tables = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%COLLATE unicase%'", []);
  if (tables.length === 0) return false;
  for (const { name } of tables) {
    const indexes = await db.getAllAsync<{ name: string; origin: string }>(`PRAGMA index_list('${name}')`, []);
    for (const index of indexes) if (index.origin === "c") await db.execAsync(`DROP INDEX "${index.name}"`);
  }
  await db.execAsync("PRAGMA writable_schema = ON");
  await db.execAsync("UPDATE sqlite_schema SET sql = replace(sql, ' COLLATE unicase', '') WHERE type = 'table' AND sql LIKE '%COLLATE unicase%'");
  await db.execAsync("PRAGMA writable_schema = OFF");
  return true;
}

/**
 * A copy of a SQLite file that is not in WAL mode. Anki files are: bytes 18 and 19 of the header are 2. A database in
 * memory cannot be WAL, and SQLite refuses to open one ("unable to open database file", code 14). Value 1 is the
 * plain rollback journal (https://www.sqlite.org/fileformat2.html#file_format_version_numbers). Data pages are the same.
 */
export function withoutWal(bytes: Uint8Array): Uint8Array {
  if (bytes[18] !== 2 && bytes[19] !== 2) return bytes;
  const copy = bytes.slice();
  copy[18] = 1;
  copy[19] = 1;
  return copy;
}

/** A SQLite file in memory, for an import or a backup: with `bytes` the file is opened, with none it is empty. */
export const makeOpenFile =
  (driver: Driver) =>
  async (bytes?: Uint8Array): Promise<FileStore> => {
    if (!bytes) return expoStore(await driver.memory());
    let db = await driver.deserialize(withoutWal(bytes));
    if (await dropUnicase(db)) {
      const fixed = await db.serializeAsync();
      await db.closeAsync();
      db = await driver.deserialize(fixed);
    }
    return expoStore(db);
  };

export const openFile = makeOpenFile({
  deserialize: (bytes) => deserializeDatabaseAsync(bytes),
  // Without `useNewConnection`, expo-sqlite gives every caller the same database in memory.
  memory: () => openDatabaseAsync(":memory:", { useNewConnection: true }),
});
