import { unzipSync } from "fflate";
import type { Store } from "../store";
import { buildDeckTree, cardFromRow, readCardRows, readNotes, readReviews, usedMediaNames } from "./collection";
import { BrokenFile, NotAnAnkiDeck, TooLarge, TooOld } from "./errors";
import { FORMATS, type Format, type Version } from "./formats";
import { Budget } from "./limits";
import { decodeMessage, META_VERSION, varintField } from "./protobuf";
import type { Progress, ReadCard, ReadCollection } from "./types";

export interface ReadOptions {
  /** Opens a SQLite file from its bytes. The caller picks the SQLite (the wasm loads differently in Node and the browser). */
  openStore: (file: Uint8Array) => Promise<Store>;
  /** The reader waits for what it returns, so a caller on the screen thread can draw and hear a cancel. */
  onProgress?: (progress: Progress) => unknown;
  signal?: AbortSignal;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const CARD_BATCH = 1000;

type Entries = Map<string, Uint8Array>;

/** Unzips the entries `wanted` accepts. Each one is counted against the budget before it is inflated. */
function unzip(bytes: Uint8Array, wanted: (name: string) => boolean, budget: Budget): Entries {
  try {
    const found = unzipSync(bytes, {
      filter: (file) => {
        if (!wanted(file.name)) return false;
        // fflate stops an entry at its declared size, so the declared size is the cap.
        budget.spend(file.originalSize);
        return true;
      },
    });
    return new Map(Object.entries(found));
  } catch (cause) {
    if (cause instanceof TooLarge) throw cause;
    throw new BrokenFile("The file is cut off or damaged.", { cause });
  }
}

function listEntries(bytes: Uint8Array): Set<string> {
  // A text file and a cut-off zip both fail to unzip. The first bytes tell them apart.
  if (!ZIP_MAGIC.every((b, i) => bytes[i] === b)) throw new NotAnAnkiDeck("The file is not a zip.");
  const names = new Set<string>();
  unzip(bytes, (name) => (names.add(name), false), new Budget());
  return names;
}

/** `meta` names the version. Without it, Anki checks for the `anki21` file. */
function versionOf(names: Set<string>, bytes: Uint8Array, budget: Budget): Version {
  if (!names.has("meta")) return names.has("collection.anki21") ? 2 : 1;
  const meta = unzip(bytes, (name) => name === "meta", budget).get("meta")!;
  const version = varintField(decodeMessage(meta), META_VERSION);
  if (version in FORMATS) return version as Version;
  throw new NotAnAnkiDeck(`Unknown package version ${version}.`);
}

const READ_ERRORS = [NotAnAnkiDeck, BrokenFile, TooLarge, TooOld];

/** Runs reading code. A failure that is not already one of our errors means the file is damaged. */
async function parsing<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (cause) {
    if (READ_ERRORS.some((E) => cause instanceof E)) throw cause;
    throw new BrokenFile("The file cannot be read.", { cause });
  }
}

/**
 * Opens the collection. The compressed copy and the unpacked copy are dropped as soon
 * as the store holds the file, so a big deck is not in memory three times.
 */
async function openCollection(
  bytes: Uint8Array,
  format: Format,
  openStore: ReadOptions["openStore"],
  budget: Budget,
): Promise<Store> {
  const entries = unzip(bytes, (name) => name === format.collectionFile, budget);
  const packed = entries.get(format.collectionFile);
  if (!packed) throw new NotAnAnkiDeck("The package has no collection.");
  entries.clear();
  return parsing(() => openStore(format.unpack(packed, budget)));
}

async function readMedia(
  bytes: Uint8Array,
  format: Format,
  budget: Budget,
  signal: AbortSignal | undefined,
  onProgress: ReadOptions["onProgress"],
): Promise<Map<string, Uint8Array>> {
  const mapEntry = unzip(bytes, (name) => name === "media", budget).get("media");
  const list = mapEntry ? format.readMediaMap(mapEntry, budget) : [];
  const wanted = new Set(list.map((m) => m.zipName));
  const files = unzip(bytes, (name) => wanted.has(name), budget);

  const media = new Map<string, Uint8Array>();
  let done = 0;
  for (const { zipName, name } of list) {
    signal?.throwIfAborted();
    const file = files.get(zipName);
    // A listed file the zip does not hold stays out. A note that uses it counts as missing.
    if (file) media.set(name, format.unpack(file, budget));
    files.delete(zipName);
    await onProgress?.({ step: "media", done: ++done, total: list.length });
  }
  return media;
}

/**
 * Reads an Anki package (.apkg or .colpkg) into plain data. It writes nothing and
 * runs no scheduler. Works in Node and in a Worker.
 *
 * Throws `NotAnAnkiDeck`, `BrokenFile`, `TooLarge`, `TooOld`, or the signal's abort error.
 * Errors from `onProgress` pass through.
 */
export async function readApkg(bytes: Uint8Array, options: ReadOptions): Promise<ReadCollection> {
  const { openStore, onProgress, signal } = options;
  signal?.throwIfAborted();
  const budget = new Budget();
  const names = listEntries(bytes);
  const format = FORMATS[versionOf(names, bytes, budget)];

  const store = await openCollection(bytes, format, openStore, budget);
  try {
    // Anki leaves new files in WAL mode, which needs shared memory. Ask SQLite to keep it in the process.
    await parsing(() => store.run("PRAGMA locking_mode = EXCLUSIVE"));
    signal?.throwIfAborted();
    const catalog = await parsing(() => format.readCatalog(store));
    const notes = await parsing(() => readNotes(store));
    const rows = await parsing(() => readCardRows(store));
    const reviews = await parsing(() => readReviews(store));

    const cards: ReadCard[] = [];
    for (let at = 0; at < rows.length; at += CARD_BATCH) {
      signal?.throwIfAborted();
      const batch = rows.slice(at, at + CARD_BATCH);
      cards.push(...(await parsing(() => batch.map((row) => cardFromRow(row, catalog.counter)))));
      await onProgress?.({ step: "cards", done: cards.length, total: rows.length });
    }

    const media = await readMedia(bytes, format, budget, signal, onProgress);
    return {
      decks: buildDeckTree(
        catalog.decks.filter((d) => !d.filtered),
        new Set(cards.map((c) => c.deckId)),
      ),
      noteTypes: catalog.noteTypes,
      notes,
      cards,
      reviews,
      media,
      missingMedia: usedMediaNames(notes).filter((name) => !media.has(name)),
      hasScheduling: rows.some((r) => r.queue !== 0),
    };
  } finally {
    // The data is already read, so a failed close is not worth reporting.
    await store.close().catch(() => undefined);
  }
}
