import type { SqlValue, Statement } from "../engine/store";

/** `opfs`: data stays after a reload. `memory`: fallback, data goes when the tab closes. */
export type StoreMode = "opfs" | "memory";

export type Request =
  | { id: number; op: "open" }
  | { id: number; op: "run"; sql: string; params?: SqlValue[] }
  | { id: number; op: "all"; sql: string; params?: SqlValue[] }
  | { id: number; op: "batch"; statements: Statement[] };

export type Reply =
  | { id: number; ok: true; mode?: StoreMode; rows?: unknown[] }
  | { id: number; ok: false; error: { name: string; message: string } };
