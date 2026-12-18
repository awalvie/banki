import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { openMemoryStore } from "../store/sqlite";

// Node cannot fetch a file:// wasm, so hand the bytes over.
const wasm = readFileSync(createRequire(import.meta.url).resolve("wa-sqlite/dist/wa-sqlite.wasm"));

/** A fresh in-memory SQLite for a test. */
export const memoryStore = () => openMemoryStore({ wasm });
