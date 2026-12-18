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
