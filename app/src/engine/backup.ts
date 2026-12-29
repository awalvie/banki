import { insertRows, type Row } from "./rows";
import { migrate, SCHEMA_VERSION } from "./schema";
import type { FileStore, SqlValue, Store } from "./store";

/** The file is not a banki backup: not SQLite, or a SQLite file that banki did not make (an Anki collection, for example). */
export class NotABackup extends Error {
  override name = "NotABackup";
  constructor() {
    super("This is not a banki backup.");
  }
}

/** The backup comes from a newer banki than this one. */
export class BackupTooNew extends Error {
  override name = "BackupTooNew";
  constructor() {
    super("This backup is from a newer banki. Update banki to restore it.");
  }
}

/** The file is a banki backup, but cut off or damaged. */
export class BrokenBackup extends Error {
  override name = "BrokenBackup";
  constructor() {
    super("This backup file is broken. Nothing was changed.");
  }
}

/** Makes a backup and restores one. In the browser it runs in the store's Web Worker. */
export interface Backup {
  /** One file with every deck, card, note, review row and file of media. */
  create(): Promise<Uint8Array>;
  /**
   * Replaces all data with the backup, all or nothing. A backup from an older banki is brought up to date first.
   * When the live database cannot be read, the backup is checked first. Only a good backup makes banki delete the broken file and start a new one.
   * Throws `NotABackup`, `BackupTooNew`, `BrokenBackup`, `OutOfRoom`, `StorageBlocked`.
   */
  restore(bytes: Uint8Array): Promise<void>;
}

type Context = {
  store: Store;
  /** Opens a SQLite file in memory; with no file, an empty database. */
  openFile: (file?: Uint8Array) => Promise<FileStore>;
  /** Throws `OutOfRoom` before any work when a backup of this many bytes cannot fit. */
  checkRoom?: (size: number) => Promise<void>;
  /**
   * Throws the live database away and makes a new, empty one behind `store`. Only a restore calls it, and only when `store`
   * cannot be read and the backup has passed its checks. Without it, a restore cannot mend a store that cannot be read.
   */
  replaceStore?: () => Promise<void>;
};

/** SQLite `application_id` of a banki backup: "bank". */
const APPLICATION_ID = 0x62616e6b;
const MAGIC = Uint8Array.from("SQLite format 3\0", (c) => c.charCodeAt(0));
/** Media rows are big, so a statement holds few of them. */
const MEDIA_PER_STATEMENT = 20;

/**
 * The decks a backup holds: a deck that is not deleted and has no deleted deck above it. A deck whose parent is
 * deleted (its Undo time has not run out) would come back as a deck with no parent, so it stays out with its tree.
 */
const KEPT_DECKS = `WITH RECURSIVE kept(id) AS (
  SELECT id FROM deck WHERE parent_id IS NULL AND deleted_at IS NULL
  UNION SELECT child.id FROM deck child JOIN kept ON child.parent_id = kept.id WHERE child.deleted_at IS NULL
) SELECT id FROM kept`;
const KEPT = `deck_id IN (${KEPT_DECKS})`;

/**
 * What a backup copies, in the order that keeps foreign keys happy. `pending_cleanup` is a note to the engine, not data.
 * `where` picks the rows to back up; a restore reads every row of the file.
 */
const TABLES: { table: string; where: string; maxRows?: number }[] = [
  { table: "deck", where: `id IN (${KEPT_DECKS})` },
  { table: "note", where: `id IN (SELECT note_id FROM card WHERE ${KEPT})` },
  { table: "card", where: KEPT },
  { table: "review", where: `card_id IN (SELECT id FROM card WHERE ${KEPT})` },
  { table: "media", where: "1", maxRows: MEDIA_PER_STATEMENT },
  { table: "setting", where: "1" },
];

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

const readRows = (store: Store, table: string, where: string, columns: string[] = ["*"]) =>
  store.all<Row>(`SELECT ${columns.join(", ")} FROM ${table} WHERE ${where}`);

/** Whether these first bytes are a SQLite file. A screen asks before it asks to replace the data. */
export const isSqlite = (bytes: Uint8Array) => MAGIC.every((b, i) => bytes[i] === b);

/** What the first 100 bytes of a SQLite file say (https://www.sqlite.org/fileformat2.html#the_database_header). */
function readHeader(bytes: Uint8Array) {
  if (bytes.length < 100 || !isSqlite(bytes)) throw new NotABackup();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pageSize = view.getUint16(16) === 1 ? 65536 : view.getUint16(16);
  return { pageSize, pages: view.getUint32(28), version: view.getUint32(60), applicationId: view.getUint32(68) };
}

type SourceObject = { type: string; name: string; sql: string | null };

/**
 * Every table of `TABLES` that is in the file must be a real table (not a view, not a virtual table).
 * A table that is missing is allowed only when `mayLack` says the migrations will make it.
 */
async function checkTables(source: Store, mayLack: boolean) {
  const objects = await source.all<SourceObject>("SELECT type, name, sql FROM sqlite_master");
  for (const { table } of TABLES) {
    const found = objects.find((o) => o.name === table);
    if (!found && mayLack) continue;
    if (!found || found.type !== "table" || /^\s*CREATE\s+VIRTUAL/i.test(found.sql ?? "")) throw new BrokenBackup();
  }
}

type DeckName = { id: SqlValue; uid: SqlValue; name: SqlValue; parent_id: SqlValue };

/** The full name of each deck, "Norsk::Verb", by its id. */
function fullNames(decks: DeckName[]): Map<SqlValue, string> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const name = (d: DeckName, seen = new Set<SqlValue>()): string => {
    const parent = seen.has(d.id) ? undefined : byId.get(d.parent_id);
    return parent ? `${name(parent, seen.add(d.id))}::${d.name}` : String(d.name);
  };
  return new Map(decks.map((d) => [d.id, name(d)]));
}

/**
 * Sync tells decks apart by uid (ADR 0018). A deck of the file whose uid is not here, but whose full name is,
 * takes the uid here, so a restore does not make a second copy of it on the other devices. This is for a backup
 * from before decks had a uid, and for one made before a sign-in.
 */
async function keepUids(store: Store, restored: Row[]): Promise<void> {
  const here = await store.all<DeckName & { deleted_at: number | null }>("SELECT id, uid, name, parent_id, deleted_at FROM deck");
  const known = new Set(here.map((d) => d.uid));
  const taken = new Set(restored.map((d) => d.uid as SqlValue));
  const names = fullNames(here);
  const free = new Map<string, SqlValue[]>();
  for (const d of here) {
    if (d.deleted_at !== null || taken.has(d.uid)) continue;
    const full = names.get(d.id)!;
    free.set(full, [...(free.get(full) ?? []), d.uid]);
  }
  const theirs = fullNames(restored as unknown as DeckName[]);
  for (const row of restored) {
    if (known.has(row.uid as SqlValue)) continue;
    const uid = free.get(theirs.get(row.id as SqlValue)!)?.shift();
    if (uid !== undefined) row.uid = uid;
  }
}

export function makeBackup({ store, openFile, checkRoom, replaceStore }: Context): Backup {
  return {

    async create() {
      const copy = await openFile();
      try {
        await migrate(copy);
        const statements = [];
        for (const { table, where, maxRows } of TABLES) statements.push(...insertRows(table, await readRows(store, table, where), maxRows));
        await copy.batch(statements);
        await copy.run(`PRAGMA application_id = ${APPLICATION_ID}`);
        return await copy.file();
      } finally {
        await copy.close();
      }
    },

    async restore(bytes) {
      const header = readHeader(bytes);
      if (header.applicationId !== APPLICATION_ID) throw new NotABackup();
      if (header.version > SCHEMA_VERSION) throw new BackupTooNew();
      if (header.pages * header.pageSize > bytes.length) throw new BrokenBackup();
      await checkRoom?.(bytes.byteLength);

      // A store that cannot be read has no schema to read column names from. A fresh database has the same one.
      const readable = await store.all("SELECT 1 FROM sqlite_master LIMIT 1").then(() => true, () => false);
      const reference = readable ? store : await openFile();
      if (!readable) await migrate(reference);

      // The file is not trusted. Read everything first, from tables and columns named by the live schema (never by
      // the file), so a bad file changes nothing. The write below is one transaction.
      const source = await openFile(bytes).catch(async () => {
        if (reference !== store) await reference.close();
        throw new BrokenBackup();
      });
      let rows: { table: string; rows: Row[]; maxRows?: number }[];
      try {
        const [check] = await source.all<{ quick_check: string }>("PRAGMA quick_check(1)");
        if (check.quick_check !== "ok") throw new BrokenBackup();
        const older = header.version < SCHEMA_VERSION;
        await checkTables(source, older);
        if (older) {
          await migrate(source);
          await checkTables(source, false);
        }
        rows = [];
        for (const { table, maxRows } of TABLES) {
          // A column the file has beyond these is left out.
          const columns = (await reference.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => quote(c.name));
          rows.push({ table, rows: await readRows(source, quote(table), "1", columns), maxRows });
        }
      } catch {
        throw new BrokenBackup();
      } finally {
        await source.close();
        if (reference !== store) await reference.close();
      }

      if (readable) await keepUids(store, rows.find((r) => r.table === "deck")!.rows);

      // Only a good backup gets this far, so the old file is never thrown away for a bad one.
      if (!readable && replaceStore) {
        await replaceStore();
        await migrate(store);
      }

      // Deleting the decks takes their cards, review rows and notes with them (ON DELETE CASCADE and the `card_orphan` trigger).
      // A sub-deck may come before its parent, so foreign keys are checked at the commit.
      await store.batch([
        { sql: "PRAGMA defer_foreign_keys = ON" },
        { sql: "DELETE FROM deck" },
        { sql: "DELETE FROM note" },
        { sql: "DELETE FROM media" },
        // A backup from before the Settings page has no rows, so its choices are the defaults.
        { sql: "DELETE FROM setting" },
        ...rows.flatMap(({ table, rows, maxRows }) => insertRows(table, rows, maxRows)),
        // The file's flags can come from other rules: work them all out here (`shows.ts`).
        { sql: "UPDATE card SET shows = -1" },
      ]);
    },
  };
}
