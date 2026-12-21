import { createEngine, makeBackup, makeImporter, type Engine } from "../../app/src/engine";
import { makeExporter } from "../../app/src/engine/export/export-apkg";
import { migrate } from "../../app/src/engine/schema";
import type { FileStore } from "../../app/src/engine/store";
import { bringBackAppStore, dropSetAsideAppStore, openAppStore, openFile, setAsideAppStore } from "./expo-store";
import { installCrypto } from "./platform";

/** The engine on an open store. A store it cannot start on is closed. */
async function engineOn(store: FileStore): Promise<Engine> {
  try {
    const clock = { now: () => Date.now() };
    const parts = { store, openFile };
    return await createEngine({ store, clock, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) });
  } catch (e) {
    await store.close().catch(() => undefined);
    throw e;
  }
}

/** Open the app's database and start the engine on it. */
export async function startEngine(): Promise<Engine> {
  installCrypto();
  return engineOn(await openAppStore());
}

/**
 * For a database that cannot be opened: make a new one from a backup. The backup is checked in full first, on an
 * empty database in memory, so a bad file changes nothing. Throws what `restore` throws.
 */
export async function rescueEngine(bytes: Uint8Array): Promise<Engine> {
  installCrypto();
  const scratch = await openFile();
  try {
    await migrate(scratch);
    await makeBackup({ store: scratch, openFile }).restore(bytes);
  } finally {
    await scratch.close();
  }
  setAsideAppStore();
  let store: FileStore | undefined;
  try {
    store = await openAppStore();
    const engine = await engineOn(store);
    await engine.restore(bytes);
    dropSetAsideAppStore();
    return engine;
  } catch (e) {
    await store?.close().catch(() => undefined);
    bringBackAppStore();
    throw e;
  }
}
