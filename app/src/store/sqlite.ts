import * as SQLite from "wa-sqlite/src/sqlite-api.js";
import SQLiteESMFactory from "wa-sqlite/dist/wa-sqlite.mjs";
import { MemoryVFS } from "wa-sqlite/src/examples/MemoryVFS.js";
import { AccessHandlePoolVFS } from "wa-sqlite/src/examples/AccessHandlePoolVFS.js";
import type { SqlValue, Store } from "../engine/store";

/**
 * wa-sqlite (SQLite compiled to WebAssembly). It runs in Node and in the browser,
 * so the tests and the app use the same SQLite. Sync build: the OPFS file pool needs it.
 */
type Open = { vfs: unknown; name: string };

// With the bytes given, wa-sqlite never builds a URL from import.meta.url (that fails inside the inlined worker).
async function open({
  wasm,
  vfs: pick,
}: {
  wasm?: BufferSource;
  vfs: (module: unknown) => Promise<Open>;
}): Promise<Store> {
  const module = await SQLiteESMFactory(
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

  await all("PRAGMA foreign_keys = ON");

  return { run: async (sql, params) => void (await all(sql, params)), all };
}

/**
 * A database in memory. Tests use this. `wasm` is the wasm file, if the loader cannot find it.
 * `file` is an existing SQLite file to open (empty database when missing).
 */
export function openMemoryStore(
  opts: { wasm?: BufferSource; file?: Uint8Array } = {},
): Promise<Store> {
  const { file, ...rest } = opts;
  return open({
    ...rest,
    vfs: async () => {
      const vfs = new MemoryVFS();
      if (file) {
        const data = new Uint8Array(file).buffer;
        vfs.mapNameToFile.set("banki", { name: "banki", flags: 0, size: file.byteLength, data });
      }
      return { vfs, name: "banki" };
    },
  });
}

/** A database in the Origin Private File System. Only works inside a Web Worker. Throws if OPFS is missing. */
export function openOpfsStore(
  opts: { wasm?: BufferSource } = {},
): Promise<Store> {
  return open({
    ...opts,
    vfs: async () => {
      const vfs = new AccessHandlePoolVFS("/banki");
      await vfs.isReady;
      return { vfs, name: "banki.db" };
    },
  });
}
