/// <reference lib="webworker" />
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?inline";
import { makeBackup } from "../engine/backup";
import { makeExporter } from "../engine/export/export-apkg";
import { makeImporter } from "../engine/import/import-apkg";
import type { SqlValue, Store } from "../engine/store";
import { createHandler, type Backend } from "./handler";
import { checkRoom } from "./storage-errors";
import { openMemoryStore, openOpfsStore } from "./sqlite";
import type { StoreMode } from "./protocol";

// The wasm is inlined, so this also works when the page opens from file://.
const loadWasm = async () => (await fetch(wasmUrl)).arrayBuffer();

async function start(): Promise<Backend> {
  const wasm = await loadWasm();
  // An import and a backup read their file in their own SQLite, in this worker, and write through the store below.
  // Only a disk store can run out of room. A memory store has its own limit.
  const backend = (store: Store, mode: StoreMode, replaceStore?: () => Promise<void>): Backend => {
    const clock = { now: () => Date.now() };
    const parts = { store, openFile: (file?: Uint8Array) => openMemoryStore({ wasm, file }), checkRoom: mode === "opfs" ? checkRoom : undefined, replaceStore };
    return { store, mode, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) };
  };
  try {
    let disk = await openOpfsStore({ wasm });
    // A restore can swap the disk store for a new one, so everything else talks to this one.
    const store: Store = { run: (sql, params) => disk.run(sql, params), all: <T,>(sql: string, params?: SqlValue[]) => disk.all<T>(sql, params), batch: (s) => disk.batch(s), close: () => disk.close() };
    return backend(store, "opfs", async () => {
      await disk.wipe();
      disk = await openOpfsStore({ wasm });
    });
  } catch (e) {
    // No OPFS (for example file://): keep working, but data goes when the tab closes.
    console.warn("banki: OPFS is not available, data stays in memory.", e);
    return backend(await openMemoryStore({ wasm }), "memory");
  }
}

// The store keeps its own line, so messages run in the order they arrive.
const handle = createHandler(start(), (reply, transfer) => self.postMessage(reply, { transfer }));
self.onmessage = (e: MessageEvent) => void handle(e.data);
