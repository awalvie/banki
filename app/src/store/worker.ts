/// <reference lib="webworker" />
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?inline";
import asyncWasmUrl from "wa-sqlite/dist/wa-sqlite-async.wasm?inline";
import { makeBackup } from "../engine/backup";
import { makeExporter } from "../engine/export/export-apkg";
import { makeImporter } from "../engine/import/import-apkg";
import type { SqlValue, Store } from "../engine/store";
import { createHandler, type Backend } from "./handler";
import { checkRoom } from "./storage-errors";
import { openIdbStore, openMemoryStore, openOpfsStore } from "./sqlite";
import type { StoreMode } from "./protocol";

// The wasm is inlined, so this also works when the page opens from file://.
const loadWasm = async (url: string) => (await fetch(url)).arrayBuffer();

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
  try {
    const open = () => openOpfsStore({ wasm });
    return wrap(open, "opfs", await open());
  } catch (e) {
    // No OPFS (a page that is not a secure context, such as plain http): use IndexedDB.
    console.warn("banki: OPFS is not available, trying IndexedDB.", e);
  }
  try {
    const asyncWasm = await loadWasm(asyncWasmUrl);
    const open = () => openIdbStore({ wasm: asyncWasm });
    return wrap(open, "idb", await open());
  } catch (e) {
    // No IndexedDB either (for example some file:// pages): keep working, but data goes when the tab closes.
    console.warn("banki: IndexedDB is not available, data stays in memory.", e);
    return backend(await openMemoryStore({ wasm }), "memory");
  }
}

// The store keeps its own line, so messages run in the order they arrive.
const handle = createHandler(start(), (reply, transfer) => self.postMessage(reply, { transfer }));
self.onmessage = (e: MessageEvent) => void handle(e.data);
