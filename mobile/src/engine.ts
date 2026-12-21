import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { createEngine, makeBackup, makeImporter, type Engine } from "../../app/src/engine";
import { makeExporter } from "../../app/src/engine/export/export-apkg";
import { installCrypto } from "./platform";
import { openAppStore, openFile } from "./expo-store";

/** Open the app's database and start the engine on it. */
export async function startEngine(): Promise<Engine> {
  installCrypto();
  const store = await openAppStore();
  const clock = { now: () => Date.now() };
  const parts = { store, openFile };
  return createEngine({ store, clock, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) });
}

/** The fixture that ships inside the app: an Anki deck with review history. */
export async function sampleDeck(): Promise<Uint8Array> {
  const [asset] = await Asset.loadAsync(require("../assets/basic-new.apkg"));
  return new File(asset.localUri!).bytes();
}
