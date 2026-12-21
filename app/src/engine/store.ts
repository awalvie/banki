/** The only thing the engine needs from a database. One SQLite connection behind it. */
export type SqlValue = string | number | null | Uint8Array;

export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface Store {
  /** Run one statement. */
  run(sql: string, params?: SqlValue[]): Promise<void>;
  /** Run one query. Each row is an object keyed by column name. */
  all<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Run statements as one transaction: all of them, or none if one fails. */
  batch(statements: Statement[]): Promise<void>;
  /** Close the connection. The store cannot be used after this. */
  close(): Promise<void>;
}

/** A store in memory that can hand over its whole SQLite file. Used to make and to read a backup. */
export interface FileStore extends Store {
  /** The database file as it is now. Call it when no write is running. */
  file(): Promise<Uint8Array>;
}

/** The device has no room for a write. The write was rolled back, so nothing is half-saved. The message is the line the screen shows. */
export class OutOfRoom extends Error {
  override name = "OutOfRoom";
  constructor() {
    super("banki ran out of room.");
  }
}

/** The browser refuses banki its storage (site data blocked, or no access to the file system). The message is the line the screen shows. */
export class StorageBlocked extends Error {
  override name = "StorageBlocked";
  constructor() {
    super("banki can't use storage here.");
  }
}
