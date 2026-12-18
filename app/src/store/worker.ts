/// <reference lib="webworker" />
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?inline";
import { makeBackup } from "../engine/backup";
import { makeImporter } from "../engine/import/import-apkg";
import type { Store } from "../engine/store";
import { createHandler, type Backend } from "./handler";
import { checkRoom } from "./storage-errors";
import { openMemoryStore, openOpfsStore } from "./sqlite";
import type { StoreMode } from "./protocol";

// The wasm is inlined, so this also works when the page opens from file://.
const loadWasm = async () => (await fetch(wasmUrl)).arrayBuffer();

async function start(): Promise<Backend> {
  const wasm = await loadWasm();
  // An import reads the package in its own SQLite, in this worker, and writes through the store below.
  // Only a disk store can run out of room. A memory store has its own limit.
  const backend = (store: Store, mode: StoreMode): Backend => ({
    store,
    mode,
    importer: makeImporter({
      store,
      clock: { now: () => Date.now() },
      openFile: (file) => openMemoryStore({ wasm, file }),
      checkRoom: mode === "opfs" ? checkRoom : undefined,
    }),
    // A backup is built and read in its own SQLite too, and written through the store below.
    backup: makeBackup({ store, openFile: (file) => openMemoryStore({ wasm, file }), checkRoom: mode === "opfs" ? checkRoom : undefined }),
  });
  try {
    return backend(await openOpfsStore({ wasm }), "opfs");
  } catch (e) {
    // No OPFS (for example file://): keep working, but data goes when the tab closes.
    console.warn("banki: OPFS is not available, data stays in memory.", e);
    return backend(await openMemoryStore({ wasm }), "memory");
  }
}

// The store keeps its own line, so messages run in the order they arrive.
const handle = createHandler(start(), (reply) => self.postMessage(reply));
self.onmessage = (e: MessageEvent) => void handle(e.data);
