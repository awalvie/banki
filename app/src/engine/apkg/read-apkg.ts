import { unzipSync, type Unzipped } from "fflate";
import { decompress } from "fzstd";
import { openMemoryStore } from "../../store/sqlite";
import { readLegacyCatalog, readModernCatalog } from "./catalog";
import { buildDeckTree, readCards, readNotes, readReviews, usedMediaNames } from "./collection";
import { BrokenFile, NotAnAnkiDeck } from "./errors";
import { readLegacyMediaMap, readModernMediaMap } from "./media";
import { decodeMessage, varintField } from "./protobuf";
import type { Progress, ReadCollection } from "./types";

export interface ReadOptions {
  /** The SQLite wasm file. The caller loads it: Node and the browser do that differently. */
  wasm: BufferSource;
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
}

/** The `meta` file says which of the three layouts the package uses. */
const COLLECTION_FILES = { 1: "collection.anki2", 2: "collection.anki21", 3: "collection.anki21b" } as const;
type Version = keyof typeof COLLECTION_FILES;
const LATEST: Version = 3;

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

function unzip(bytes: Uint8Array): Unzipped {
  // A text file and a cut-off zip both fail to unzip. The first bytes tell them apart.
  if (!ZIP_MAGIC.every((b, i) => bytes[i] === b)) throw new NotAnAnkiDeck("The file is not a zip.");
  try {
    return unzipSync(bytes);
  } catch (cause) {
    throw new BrokenFile("The file is cut off or damaged.", { cause });
  }
}

/** With no `meta`, Anki checks for the `anki21` file. */
function versionOf(files: Unzipped): Version {
  if (files.meta) {
    const version = varintField(decodeMessage(files.meta), 1);
    if (version in COLLECTION_FILES) return version as Version;
    throw new NotAnAnkiDeck(`Unknown package version ${version}.`);
  }
  return files["collection.anki21"] ? 2 : 1;
}

/**
 * Reads an Anki package (.apkg or .colpkg) into plain data. It writes nothing and
 * runs no scheduler. Works in Node and in a Worker.
 *
 * Throws `NotAnAnkiDeck`, `BrokenFile`, or the signal's abort error.
 */
export async function readApkg(bytes: Uint8Array, options: ReadOptions): Promise<ReadCollection> {
  const { wasm, onProgress, signal } = options;
  try {
    signal?.throwIfAborted();
    const files = unzip(bytes);
    const version = versionOf(files);
    const collectionFile = files[COLLECTION_FILES[version]];
    if (!collectionFile) throw new NotAnAnkiDeck("The package has no collection.");
    const latest = version === LATEST;

    const store = await openMemoryStore({
      wasm,
      file: latest ? decompress(collectionFile) : collectionFile,
    });
    // Anki leaves new files in WAL mode. The memory file system cannot share WAL
    // memory, so ask SQLite to keep it in the process.
    await store.run("PRAGMA locking_mode = EXCLUSIVE");
    signal?.throwIfAborted();

    const catalog = await (latest ? readModernCatalog(store) : readLegacyCatalog(store));
    const notes = await readNotes(store);
    const { cards, hasScheduling } = await readCards(store, catalog, (done, total) => {
      onProgress?.({ step: "cards", done, total });
      signal?.throwIfAborted();
    });
    const reviews = await readReviews(store);

    const mediaMap = files.media
      ? latest
        ? readModernMediaMap(files.media)
        : readLegacyMediaMap(files.media)
      : [];
    const media = new Map<string, Uint8Array>();
    for (const { zipName, name } of mediaMap) {
      signal?.throwIfAborted();
      const file = files[zipName];
      // A listed file the zip does not hold counts as missing, if a note uses it.
      if (file) media.set(name, latest ? decompress(file) : file);
      onProgress?.({ step: "media", done: media.size, total: mediaMap.length });
    }

    return {
      decks: buildDeckTree(catalog.decks.filter((d) => !d.filtered)),
      noteTypes: catalog.noteTypes,
      notes,
      cards,
      reviews,
      media,
      missingMedia: usedMediaNames(notes).filter((name) => !media.has(name)),
      hasScheduling,
    };
  } catch (e) {
    if (signal?.aborted || e instanceof NotAnAnkiDeck || e instanceof BrokenFile) throw e;
    throw new BrokenFile("The file cannot be read.", { cause: e });
  }
}
