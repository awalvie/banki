import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Driver, ExpoDb } from "../src/expo-store";

/**
 * A stand-in for expo-sqlite's database, on Node's own SQLite. It has the same calls and the same rules:
 * `execAsync` takes many statements and no parameters, `runAsync` and `getAllAsync` take parameters.
 * Like the phone, it has no `fold` function, so the engine's search does not run on it.
 */
export function nodeExpoDb(file?: Uint8Array): ExpoDb {
  if (!file) return nodeExpoFile(":memory:");
  // Node's SQLite cannot open bytes in memory, so the bytes go to a temp file first.
  const path = join(mkdtempSync(join(tmpdir(), "banki-")), "file.db");
  writeFileSync(path, file);
  return nodeExpoFile(path);
}

/** The same on a database file of the given path. */
export function nodeExpoFile(path: string): ExpoDb {
  const db = new DatabaseSync(path);
  return {
    execAsync: async (sql) => void db.exec(sql),
    runAsync: async (sql: string, params?: unknown) => {
      const r = db.prepare(sql).run(...((params as never[]) ?? []));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    getAllAsync: async <T>(sql: string, params?: unknown) => db.prepare(sql).all(...((params as never[]) ?? [])) as T[],
    closeAsync: async () => db.close(),
    // Node's SQLite has no serialize call. A file database is read back as it is; a memory one is copied with VACUUM INTO.
    serializeAsync: async () => {
      if (path !== ":memory:") {
        // Anki files are in WAL mode, so a change sits in the -wal file until a checkpoint.
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        return new Uint8Array(readFileSync(path));
      }
      const copy = join(mkdtempSync(join(tmpdir(), "banki-")), "copy.db");
      db.exec(`VACUUM INTO '${copy}'`);
      return new Uint8Array(readFileSync(copy));
    },
  } as ExpoDb;
}

export const nodeDriver: Driver = {
  deserialize: async (bytes) => nodeExpoDb(bytes),
  memory: async () => nodeExpoDb(),
};
