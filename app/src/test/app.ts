import { createEngine } from "../engine/engine";
import type { Store } from "../engine/store";
import { memoryStore, testBackup, testExporter, testImporter } from "./memory-store";

/** An engine on a fresh database with a clock the test sets. `wrap` can stand between the engine and the store. */
export async function testApp(start: number, wrap: (store: Store) => Store = (s) => s) {
  const store = await memoryStore();
  let t = start;
  const clock = { now: () => t, set: (ms: number) => (t = ms), pass: (ms: number) => (t += ms) };
  const engine = await createEngine({ store: wrap(store), clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store, clock) });
  return { store, clock, engine };
}
