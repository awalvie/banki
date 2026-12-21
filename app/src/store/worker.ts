/// <reference lib="webworker" />
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?inline";
import asyncWasmUrl from "wa-sqlite/dist/wa-sqlite-async.wasm?inline";
import { makeBackup } from "../engine/backup";
import { makeExporter } from "../engine/export/export-apkg";
import { makeImporter } from "../engine/import/import-apkg";
import type { SqlValue, Store } from "../engine/store";
import { hasOpfs, openDisk, StoreLocked } from "./disk";
import { createHandler, type Backend } from "./handler";
import { workerTab } from "./tab-lock";
import { adoptStray, type Stray } from "./stray";
import { checkRoom } from "./storage-errors";
import { IDB_NAME, openIdbStore, openMemoryStore, openOpfsStore } from "./sqlite";
import type { Reply, StoreMode } from "./protocol";

// The wasm is inlined, so this also works when the page opens from file://.
const loadWasm = async (url: string) => (await fetch(url)).arrayBuffer();

/**
 * Takes the lock that says "this worker has the decks", and holds it until the worker ends. false: another tab has it.
 * It also keeps two tabs that start at the same moment from each making their own OPFS files.
 */
const takeLock = () =>
  new Promise<boolean>((answer, fail) => {
    if (!navigator.locks) return answer(true);
    navigator.locks
      .request("banki-store", { ifAvailable: true }, (lock) => {
        answer(lock !== null);
        return lock ? new Promise<never>(() => undefined) : undefined;
      })
      .catch(fail);
  });

/** Old decks in IndexedDB beside the OPFS store (see `stray.ts`). A fault here never stops the start. */
async function findStray(main: Store, wasm: ArrayBuffer): Promise<Stray | null> {
  try {
    if (typeof indexedDB === "undefined" || (indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === IDB_NAME))) return null;
    const old = await openIdbStore({ wasm: await loadWasm(asyncWasmUrl) });
    const stray = await adoptStray({ main, stray: old, openFile: (file) => openMemoryStore({ wasm, file }), checkRoom });
    if (!stray) await old.close();
    return stray;
  } catch (e) {
    console.warn("banki: could not read the old IndexedDB database.", e);
    return null;
  }
}

const post = (reply: Reply, transfer?: Transferable[]) => self.postMessage(reply, { transfer });
// Plain http has no web locks. Read before the IndexedDB store opens, which adds a stand-in.
const tab = workerTab(self.name, () => post({ lost: true }));

async function start(): Promise<Backend> {
  const wasm = await loadWasm(wasmUrl);
  // An import and a backup read their file in their own SQLite, in this worker, and write through the store below.
  // Only a disk store (OPFS or IndexedDB) can run out of room. A memory store has its own limit.
  const backend = (store: Store, mode: StoreMode, replaceStore?: () => Promise<void>): Backend => {
    const clock = { now: () => Date.now() };
    const parts = { store, openFile: (file?: Uint8Array) => openMemoryStore({ wasm, file }), checkRoom: mode !== "memory" ? checkRoom : undefined, replaceStore };
    return { store, mode, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) };
  };
  // A restore can swap the disk store for a new one, so everything else talks to this one.
  const wrap = (open: () => Promise<Store & { wipe(): Promise<void> }>, mode: StoreMode, first: Store & { wipe(): Promise<void> }) => {
    let disk = first;
    const store: Store = { run: (sql, params) => disk.run(sql, params), all: <T,>(sql: string, params?: SqlValue[]) => disk.all<T>(sql, params), batch: (s) => disk.batch(s), close: () => disk.close() };
    return backend(store, mode, async () => {
      await disk.wipe();
      disk = await open();
    });
  };
  // With OPFS, any failure stops the start: an empty IndexedDB store in its place would hide the decks.
  if (await hasOpfs(self)) {
    const open = () => openOpfsStore({ wasm });
    const first = await openDisk({ lock: takeLock, open, sleep: (ms) => new Promise((done) => setTimeout(done, ms)) });
    return { ...wrap(open, "opfs", first), stray: await findStray(first, wasm) };
  }
  // No OPFS (a page that is not a secure context, such as plain http): use IndexedDB, in one tab at a time.
  try {
    const asyncWasm = await loadWasm(asyncWasmUrl);
    const open = async () => {
      await tab?.claim();
      return openIdbStore({ wasm: asyncWasm });
    };
    return wrap(open, "idb", await open());
  } catch (e) {
    if (e instanceof StoreLocked || tab?.lost) throw new StoreLocked();
    // No IndexedDB either (for example some file:// pages): keep working, but data goes when the tab closes.
    console.warn("banki: IndexedDB is not available, data stays in memory.", e);
    return backend(await openMemoryStore({ wasm }), "memory");
  }
}

// The store keeps its own line, so messages run in the order they arrive.
const handle = createHandler(start(), post, tab);
// wa-sqlite does not wait for some of its writes. When the tab has lost the decks they are refused, as they should be.
self.onunhandledrejection = (e) => {
  if (tab?.lost) e.preventDefault();
};
self.onmessage = (e: MessageEvent) => void handle(e.data);
