/// <reference lib="webworker" />
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?inline";
import type { Store } from "../engine/store";
import { openMemoryStore, openOpfsStore } from "./sqlite";
import type { Reply, Request, StoreMode } from "./protocol";

// The wasm is inlined, so this also works when the page opens from file://.
const loadWasm = async () => (await fetch(wasmUrl)).arrayBuffer();

async function start(): Promise<{ store: Store; mode: StoreMode }> {
  const wasm = await loadWasm();
  try {
    return { store: await openOpfsStore({ wasm }), mode: "opfs" };
  } catch (e) {
    // No OPFS (for example file://): keep working, but data goes when the tab closes.
    console.warn("banki: OPFS is not available, data stays in memory.", e);
    return { store: await openMemoryStore({ wasm }), mode: "memory" };
  }
}

const ready = start();

// The store keeps its own line, so messages run in the order they arrive.
self.onmessage = async (e: MessageEvent<Request>) => {
  const msg = e.data;
  let reply: Reply;
  try {
    const { store, mode } = await ready;
    if (msg.op === "open") reply = { id: msg.id, ok: true, mode };
    else if (msg.op === "run") {
      await store.run(msg.sql, msg.params);
      reply = { id: msg.id, ok: true };
    } else if (msg.op === "batch") {
      await store.batch(msg.statements);
      reply = { id: msg.id, ok: true };
    } else reply = { id: msg.id, ok: true, rows: await store.all(msg.sql, msg.params) };
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    reply = { id: msg.id, ok: false, error: { name: e.name, message: e.message } };
  }
  self.postMessage(reply);
};
