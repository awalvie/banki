import { insertRows, type Row } from "./rows";
import { migrate, SCHEMA_VERSION } from "./schema";
import type { FileStore, Store } from "./store";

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
};

/** SQLite `application_id` of a banki backup: "bank". */
const APPLICATION_ID = 0x62616e6b;
const MAGIC = "SQLite format 3\0";
/** Media rows are big, so a statement holds few of them. */
const MEDIA_PER_STATEMENT = 20;

/**
 * What a backup copies, in the order that keeps foreign keys happy. A deck that was deleted (its Undo time
 * has not run out) is left out, and so are its cards. `pending_cleanup` is a note to the engine, not data.
 */
const LIVE = "deck_id IN (SELECT id FROM live_deck)";
const TABLES: { table: string; where: string; maxRows?: number }[] = [
  { table: "deck", where: "deleted_at IS NULL" },
  { table: "note", where: `id IN (SELECT note_id FROM card WHERE ${LIVE})` },
  { table: "card", where: LIVE },
  { table: "review", where: `card_id IN (SELECT id FROM card WHERE ${LIVE})` },
  { table: "media", where: "1", maxRows: MEDIA_PER_STATEMENT },
];

const readRows = (store: Store, table: string, where: string) => store.all<Row>(`SELECT * FROM ${table} WHERE ${where}`);

/** What the first 100 bytes of a SQLite file say (https://www.sqlite.org/fileformat2.html#the_database_header). */
function readHeader(bytes: Uint8Array) {
  if (bytes.length < 100 || new TextDecoder("latin1").decode(bytes.subarray(0, 16)) !== MAGIC) throw new NotABackup();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pageSize = view.getUint16(16) === 1 ? 65536 : view.getUint16(16);
  return { pageSize, pages: view.getUint32(28), version: view.getUint32(60), applicationId: view.getUint32(68) };
}

export function makeBackup({ store, openFile, checkRoom }: Context): Backup {
  return {
    async create() {
      const copy = await openFile();
      try {
        await migrate(copy);
        const statements = [];
        for (const { table, where, maxRows } of TABLES) statements.push(...insertRows(table, await readRows(store, table, where), maxRows));
        await copy.batch(statements);
        await copy.run(`PRAGMA application_id = ${APPLICATION_ID}`);
        return copy.file();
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

      // Read everything first. The write below is one transaction, so a bad file changes nothing.
      const source = await openFile(bytes).catch(() => {
        throw new BrokenBackup();
      });
      let rows: { table: string; rows: Row[]; maxRows?: number }[];
      try {
        await migrate(source);
        const [check] = await source.all<{ quick_check: string }>("PRAGMA quick_check(1)");
        if (check.quick_check !== "ok") throw new BrokenBackup();
        rows = [];
        for (const { table, maxRows } of TABLES) rows.push({ table, rows: await readRows(source, table, "1"), maxRows });
      } catch (e) {
        throw e instanceof BrokenBackup ? e : new BrokenBackup();
      } finally {
        await source.close();
      }

      // Deleting the decks takes their cards, review rows and notes with them (ON DELETE CASCADE and the `card_orphan` trigger).
      await store.batch([
        { sql: "DELETE FROM deck" },
        { sql: "DELETE FROM note" },
        { sql: "DELETE FROM media" },
        ...rows.flatMap(({ table, rows, maxRows }) => insertRows(table, rows, maxRows)),
      ]);
    },
  };
}
