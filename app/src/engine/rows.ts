import type { SqlValue, Statement } from "./store";

/** A value that is SQL, not data: for example a lookup of an id. `?` marks each of `params`. */
export type Sql = { sql: string; params: SqlValue[] };
export const sql = (text: string, ...params: SqlValue[]): Sql => ({ sql: text, params });

export type Row = Record<string, SqlValue | Sql>;

/** SQLite takes a bounded number of `?` in one statement. Rows go in chunks below that. */
const MAX_PARAMS = 8000;

const isSql = (v: SqlValue | Sql): v is Sql => typeof v === "object" && v !== null && !(v instanceof Uint8Array);
const mark = (v: SqlValue | Sql) => (isSql(v) ? v.sql : "?");
const params = (v: SqlValue | Sql) => (isSql(v) ? v.params : [v]);

/**
 * The one place that writes rows by column name, for the import and for Undo. A table that
 * gains a column changes the row objects, not this. Every row must have the same keys.
 * `maxRows` keeps a statement small when a row holds a big blob.
 */
export function insertRows(table: string, rows: Row[], maxRows = Infinity): Statement[] {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]);
  const marks = (row: Row) => `(${columns.map((c) => mark(row[c])).join(", ")})`;
  const values = (row: Row) => columns.flatMap((c) => params(row[c]));
  const perStatement = Math.max(1, Math.min(maxRows, Math.floor(MAX_PARAMS / Math.max(1, values(rows[0]).length))));
  const statements: Statement[] = [];
  for (let at = 0; at < rows.length; at += perStatement) {
    const chunk = rows.slice(at, at + perStatement);
    statements.push({
      sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${chunk.map(marks).join(", ")}`,
      params: chunk.flatMap(values),
    });
  }
  return statements;
}

/** One change: set the columns of `set` on the rows where every column of `where` holds its value. */
export type RowUpdate = { set: Row; where: Row };

/** The one place that changes rows by column name, as `insertRows` is for new rows. */
export function updateRows(table: string, updates: RowUpdate[]): Statement[] {
  const assign = (row: Row) => Object.keys(row).map((c) => `${c} = ${mark(row[c])}`);
  return updates.map(({ set, where }) => ({
    sql: `UPDATE ${table} SET ${assign(set).join(", ")} WHERE ${assign(where).join(" AND ")}`,
    params: [set, where].flatMap((row) => Object.keys(row).flatMap((c) => params(row[c]))),
  }));
}
