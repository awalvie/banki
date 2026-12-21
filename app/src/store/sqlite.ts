import * as SQLite from "wa-sqlite/src/sqlite-api.js";
import SQLiteESMFactory from "wa-sqlite/dist/wa-sqlite.mjs";
import SQLiteAsyncESMFactory from "wa-sqlite/dist/wa-sqlite-async.mjs";
import { MemoryVFS } from "wa-sqlite/src/examples/MemoryVFS.js";
import { AccessHandlePoolVFS } from "wa-sqlite/src/examples/AccessHandlePoolVFS.js";
import { IDBBatchAtomicVFS } from "wa-sqlite/src/examples/IDBBatchAtomicVFS.js";
import { installLocks } from "./locks";
import { storageError } from "./storage-errors";
import type { FileStore, SqlValue, Store, Statement } from "../engine/store";

/**
 * wa-sqlite (SQLite compiled to WebAssembly). It runs in Node and in the browser,
 * so the tests and the app use the same SQLite. The memory and OPFS stores use the sync build (the OPFS file pool
 * needs it). The IndexedDB store uses the async build, because IndexedDB is async.
 */
type Open = { vfs: unknown; name: string };

// With the bytes given, wa-sqlite never builds a URL from import.meta.url (that fails inside the inlined worker).
async function open({
  wasm,
  async: isAsync,
  vfs: pick,
}: {
  wasm?: BufferSource;
  async?: boolean;
  vfs: (module: unknown) => Promise<Open>;
}): Promise<Store> {
  const module = await (isAsync ? SQLiteAsyncESMFactory : SQLiteESMFactory)(
    wasm ? { wasmBinary: wasm, locateFile: () => "" } : undefined,
  );
  const sqlite3 = SQLite.Factory(module);
  const { vfs, name } = await pick(module);
  sqlite3.vfs_register(vfs, true);
  const db = await sqlite3.open_v2(name);

  async function unqueuedAll<T>(sql: string, params: SqlValue[] = []) {
    const rows: T[] = [];
    for await (const stmt of sqlite3.statements(db, sql)) {
      if (params.length) sqlite3.bind_collection(stmt, params);
      const cols = sqlite3.column_names(stmt);
      while ((await sqlite3.step(stmt)) === SQLite.SQLITE_ROW) {
        const row = sqlite3.row(stmt);
        rows.push(
          Object.fromEntries(
            cols.map((c: string, i: number) => [c, row[i]]),
          ) as T,
        );
      }
    }
    return rows;
  }

  // One connection runs one statement at a time. Calls wait in line, so they never mix.
  let line: Promise<unknown> = Promise.resolve();
  const all = <T>(sql: string, params?: SqlValue[]): Promise<T[]> => {
    const result = line.then(() => unqueuedAll<T>(sql, params));
    line = result.catch(() => undefined);
    return result;
  };

  // SQLite lower() only knows ASCII. `fold` lowers every letter, so a search for "å" finds "Å".
  sqlite3.create_function(db, "fold", 1, SQLite.SQLITE_UTF8 | SQLite.SQLITE_DETERMINISTIC, 0, (ctx: number, values: Uint32Array) => {
    const text = sqlite3.value(values[0]);
    sqlite3.result(ctx, typeof text === "string" ? text.toLowerCase() : text);
  });

  // The whole transaction takes one place in the line, so no other call can run inside it.
  const batch = (statements: Statement[]): Promise<void> => {
    const result = line.then(async () => {
      await unqueuedAll("BEGIN");
      try {
        for (const s of statements) await unqueuedAll(s.sql, s.params);
        await unqueuedAll("COMMIT");
      } catch (e) {
        // SQLite may have rolled back already (a full disk does), so a failed ROLLBACK must not hide the first error.
        await unqueuedAll("ROLLBACK").catch(() => undefined);
        throw e;
      }
    });
    line = result.catch(() => undefined);
    return result;
  };

  await all("PRAGMA foreign_keys = ON");

  // The caller hears of a full or blocked disk by name, whatever the write was.
  const named = async <T>(work: Promise<T>): Promise<T> => work.catch(async (e) => { throw await storageError(e); });
  return {
    run: (sql, params) => named(all(sql, params).then(() => undefined)),
    all: (sql, params) => named(all(sql, params)),
    batch: (statements) => named(batch(statements)),
    close: async () => {
      await line;
      await sqlite3.close(db);
    },
  };
}

/**
 * A copy of the file `name` that a MemoryVFS holds. wa-sqlite has no serialize call, and MemoryVFS keeps each
 * file as one ArrayBuffer (`data`, possibly bigger than the file) and its `size`. It is the one place that reads them.
 */
function memoryFile(vfs: MemoryVFS, name: string): Uint8Array {
  const file = vfs.mapNameToFile.get(name);
  if (!file) throw new Error("The database file is not there.");
  return new Uint8Array(file.data, 0, file.size).slice();
}

/**
 * A database in memory. `wasm` is the wasm file, if the loader cannot find it.
 * `file` is an existing SQLite file to open, for example one from an Anki package.
 * It stays read-only in practice: the file system keeps the bytes it is given.
 */
export async function openMemoryStore(
  opts: { wasm?: BufferSource; file?: Uint8Array } = {},
): Promise<FileStore> {
  const { file, ...rest } = opts;
  const vfs = new MemoryVFS();
  const store = await open({
    ...rest,
    vfs: async () => {
      if (file) {
        const whole = file.byteOffset === 0 && file.byteLength === file.buffer.byteLength;
        // Take the buffer as it is when the file is all of it, so a big file is not copied.
        const data = (whole ? file.buffer : file.slice().buffer) as ArrayBuffer;
        vfs.mapNameToFile.set("banki", { name: "banki", flags: 0, size: file.byteLength, data });
      }
      return { vfs, name: "banki" };
    },
  });
  return {
    ...store,
    file: async () => memoryFile(vfs, "banki"),
  };
}

/**
 * A database in the Origin Private File System. Only works inside a Web Worker. Throws if OPFS is missing.
 * `wipe` closes it and deletes its file, for a file that cannot be read. Open a new store after it.
 */
export async function openOpfsStore(
  opts: { wasm?: BufferSource } = {},
): Promise<Store & { wipe(): Promise<void> }> {
  let pool: AccessHandlePoolVFS | undefined;
  const store = await open({
    ...opts,
    vfs: async () => {
      pool = new AccessHandlePoolVFS("/banki");
      try {
        await pool.isReady;
      } catch (e) {
        // One file was held (another tab). Give back the ones this worker got, so the other tab, or a later try, can have them.
        await new Promise((done) => setTimeout(done, 50));
        await pool.close();
        throw e;
      }
      return { vfs: pool, name: "banki.db" };
    },
  });
  return {
    ...store,
    wipe: async () => {
      // A file that is not a database may not close cleanly. It goes anyway.
      await store.close().catch(() => undefined);
      await pool?.close();
      await (await navigator.storage.getDirectory()).removeEntry("banki", { recursive: true });
    },
  };
}

/**
 * A database in IndexedDB. It works on plain `http` too, where OPFS does not. Works in a worker or a page.
 * `wipe` closes it and deletes its files, for a file that cannot be read. Open a new store after it.
 * `wasm` is the async build.
 */
export async function openIdbStore(
  opts: { wasm?: BufferSource } = {},
): Promise<Store & { wipe(): Promise<void> }> {
  if (typeof indexedDB === "undefined") throw new Error("IndexedDB is not available.");
  installLocks();
  let idb: IDBBatchAtomicVFS | undefined;
  const store = await open({
    ...opts,
    async: true,
    vfs: async () => {
      idb = new IDBBatchAtomicVFS(IDB_NAME);
      return { vfs: idb, name: "banki.db" };
    },
  });
  return {
    ...store,
    wipe: async () => {
      await store.close().catch(() => undefined);
      await idb?.close().catch(() => undefined);
      // One transaction that removes the files and no more: the tab that owns the decks stays on record (`tab-lock.ts`),
      // and a tab that lost them cannot run it. File paths start with "/".
      await deleteFiles();
    },
  };
}

/** Deletes every block of every file. */
function deleteFiles(): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("blocks", "readwrite");
      tx.objectStore("blocks").delete(IDBKeyRange.lowerBound(["/"]));
      tx.oncomplete = () => (open.result.close(), resolve());
      tx.onabort = () => (open.result.close(), reject(tx.error ?? new Error("The database was not cleared.")));
    };
  });
}

export const IDB_NAME = "banki";
