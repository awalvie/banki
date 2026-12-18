import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Clock } from "../engine/engine";
import { makeExporter } from "../engine/export/export-apkg";
import { makeBackup } from "../engine/backup";
import { makeImporter } from "../engine/import/import-apkg";
import type { Store } from "../engine/store";
import { openMemoryStore } from "../store/sqlite";

// Node cannot fetch a file:// wasm, so hand the bytes over.
const wasm = readFileSync(createRequire(import.meta.url).resolve("wa-sqlite/dist/wa-sqlite.wasm"));

/** A fresh in-memory SQLite for a test. */
export const memoryStore = () => openMemoryStore({ wasm });

/** Opens an Anki collection file from its bytes. */
export const openFile = (file?: Uint8Array) => openMemoryStore({ wasm, file });

/** The importer an engine in a test uses. */
export const testImporter = (store: Store, clock: Clock) => makeImporter({ store, clock, openFile });

/** The backup an engine in a test uses. */
export const testBackup = (store: Store) => makeBackup({ store, openFile });

/** The exporter an engine in a test uses. */
export const testExporter = (store: Store, clock: Clock = { now: () => Date.now() }) => makeExporter({ store, openFile, clock });
