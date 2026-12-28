import type { ImportOptions, ImportProgress, ImportResult } from "../engine";
import type { SqlValue, Statement } from "../engine/store";

/**
 * `opfs`: data stays after a reload (secure context). `idb`: the same, in IndexedDB, for plain `http`.
 * `memory`: last fallback, data goes when the tab closes.
 */
export type StoreMode = "opfs" | "idb" | "memory";

export type Request =
  | { id: number; op: "open" }
  | { id: number; op: "run"; sql: string; params?: SqlValue[] }
  | { id: number; op: "all"; sql: string; params?: SqlValue[] }
  | { id: number; op: "batch"; statements: Statement[] }
  | { id: number; op: "import"; bytes: Uint8Array; ifHere?: ImportOptions["ifHere"]; into?: number; look?: boolean }
  | { id: number; op: "backup" }
  | { id: number; op: "restore"; bytes: Uint8Array }
  | { id: number; op: "export"; deckId: number }
  /** Old decks kept apart from the ones banki shows (see `stray.ts`): are there any, their backup file, and that the user has it. */
  | { id: number; op: "stray" }
  | { id: number; op: "strayFile" }
  | { id: number; op: "straySaved" }
  /** Stops the import that was asked for with id `target`. It gets no reply. */
  | { id: number; op: "cancel"; target: number }
  /** Lets the import `target` write, after it said `writing`. From then on it cannot be stopped. It gets no reply. */
  | { id: number; op: "go"; target: number }
  /** The page woke up: does this tab still have the decks? It gets no reply. */
  | { id: number; op: "check" };

/** What each request answers with. */
export interface Answers {
  open: StoreMode;
  run: void;
  all: unknown[];
  batch: void;
  import: ImportResult;
  backup: Uint8Array;
  restore: void;
  export: Uint8Array;
  stray: boolean;
  strayFile: Uint8Array;
  straySaved: void;
}

export type Reply =
  | { id: number; ok: true; value: Answers[keyof Answers] }
  | { id: number; ok: false; error: { name: string; message: string; /** The deck of an `AlreadyHere`. */ deck?: string } }
  /** Sent while an import runs, before its reply. */
  | { id: number; progress: ImportProgress }
  /** Another tab took the decks over. Nothing this worker does is saved from now on. */
  | { lost: true };
