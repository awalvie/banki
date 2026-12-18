import type { SqlValue, Statement } from "./store";

/** A value that is SQL, not data: for example a lookup of an id. `?` marks each of `params`. */
export type Sql = { sql: string; params: SqlValue[] };
export const sql = (text: string, ...params: SqlValue[]): Sql => ({ sql: text, params });

export type Row = Record<string, SqlValue | Sql>;

/** SQLite takes a bounded number of `?` in one statement. Rows go in chunks below that. */
const MAX_PARAMS = 8000;

const isSql = (v: SqlValue | Sql): v is Sql => typeof v === "object" && v !== null && !(v instanceof Uint8Array);

/**
 * The one place that writes rows by column name, for the import and for Undo. A table that
 * gains a column changes the row objects, not this. Every row must have the same keys.
 * `maxRows` keeps a statement small when a row holds a big blob. `skipDuplicates` leaves a row out
 * when its key is already there, instead of failing.
 */
export function insertRows(table: string, rows: Row[], maxRows = Infinity, skipDuplicates = false): Statement[] {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]);
  const marks = (row: Row) => `(${columns.map((c) => (isSql(row[c]) ? row[c].sql : "?")).join(", ")})`;
  const values = (row: Row) => columns.flatMap((c) => (isSql(row[c]) ? row[c].params : [row[c]]));
  const perStatement = Math.max(1, Math.min(maxRows, Math.floor(MAX_PARAMS / Math.max(1, values(rows[0]).length))));
  const statements: Statement[] = [];
  for (let at = 0; at < rows.length; at += perStatement) {
    const chunk = rows.slice(at, at + perStatement);
    statements.push({
      sql: `INSERT ${skipDuplicates ? "OR IGNORE " : ""}INTO ${table} (${columns.join(", ")}) VALUES ${chunk.map(marks).join(", ")}`,
      params: chunk.flatMap(values),
    });
  }
  return statements;
}
