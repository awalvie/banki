import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Each item moves the database one version up (`user_version`). Never edit an old item: add a new one. */
const MIGRATIONS = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE user (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     name_key TEXT NOT NULL UNIQUE,
     password TEXT NOT NULL,
     seq INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE session (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     used_at INTEGER NOT NULL
   );
   CREATE INDEX session_user ON session (user_id);
   CREATE TABLE row (
     user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     key TEXT NOT NULL,
     seq INTEGER NOT NULL,
     changed INTEGER NOT NULL,
     deleted INTEGER NOT NULL,
     data TEXT,
     PRIMARY KEY (user_id, kind, key)
   );
   CREATE UNIQUE INDEX row_seq ON row (user_id, seq);
   -- The media bytes that a login has sent. Only these can it read.
   CREATE TABLE media (
     user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     hash TEXT NOT NULL,
     PRIMARY KEY (user_id, hash)
   );
   CREATE INDEX media_hash ON media (hash);
   CREATE TABLE media_name (
     user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     hash TEXT NOT NULL,
     PRIMARY KEY (user_id, name)
   );`,
];

export type Data = { db: DatabaseSync; dir: string; /** Made with the data folder, and again by `banki restored`. */ server: string };

/** Runs `work` in one transaction. `work` must not be async: nothing else may run in between. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export const databaseFile = (dir: string) => path.join(dir, "banki.db");

/** For `banki restored`: with a new id, every device sends all it has again. A server that runs keeps its old id. */
export function renewServer({ db }: Data): void {
  db.prepare("UPDATE meta SET value = ? WHERE key = 'server'").run(randomUUID());
}

export function openData(dir: string): Data {
  fs.mkdirSync(path.join(dir, "media", "tmp"), { recursive: true });
  const db = new DatabaseSync(databaseFile(dir));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON");
  const server = transaction(db, () => {
    const version = Number(db.prepare("PRAGMA user_version").get()!.user_version);
    if (version > MIGRATIONS.length) throw new Error("The data is from a newer banki.");
    for (const migration of MIGRATIONS.slice(version)) db.exec(migration);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('server', ?)").run(randomUUID());
    return String(db.prepare("SELECT value FROM meta WHERE key = 'server'").get()!.value);
  });
  return { db, dir, server };
}
