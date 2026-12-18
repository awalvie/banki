import type { SqlValue } from "../store";

/** One row from a query, keyed by column name. */
export type Row = Record<string, SqlValue>;

export const utf8 = new TextDecoder();
