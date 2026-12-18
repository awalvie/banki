import { uuid } from "../crypto";
import { readApkg, type ReadOptions } from "../apkg/read-apkg";
import type { Clock } from "../engine";
import type { Store } from "../store";
import { AlreadyHere } from "./errors";
import { replayMemory } from "./memory";
import { readMedia } from "../media";
import { loadExisting } from "./existing";
import { planImport, type Plan } from "./plan";
import type { ImportedDeck, Importer } from "./types";

type Context = {
  store: Store;
  clock: Clock;
  openFile: ReadOptions["openStore"];
  /** Throws `OutOfRoom` before any work when a package of this many bytes cannot fit. */
  checkRoom?: (size: number) => Promise<void>;
};

const GUIDS_PER_QUERY = 500;

/** Lets a waiting message (a cancel) run, then goes on. */
const yieldToMessages = () => new Promise<void>((done) => setTimeout(done, 0));

/**
 * Makes the importer: reads a package, then writes decks, notes, cards, reviews and media in one transaction.
 * It runs where the store lives, so in the browser it runs inside the store's Web Worker, off the main thread.
 */
export function makeImporter({ store, clock, openFile, checkRoom }: Context): Importer {
  return async (bytes, { onProgress, signal, ifHere }) => {
    await checkRoom?.(bytes.byteLength);
    const collection = await readApkg(bytes, { openStore: openFile, onProgress, signal });
    signal?.throwIfAborted();

    const [{ decks: existingDecks }] = await store.all<{ decks: number }>("SELECT COUNT(*) AS decks FROM live_deck");
    const now = clock.now();
    // The new decks carry this key, so they are found again by it, whatever ids they got and whoever else writes.
    const importKey = uuid();
    const topNames = (await store.all<{ name: string }>("SELECT name FROM live_deck WHERE parent_id IS NULL")).map((d) => d.name);
    const plan = await planImport(collection, {
      now,
      importKey,
      existingDecks,
      keepBoth: ifHere === "keepBoth" ? { deckNames: topNames } : undefined,
      taken: topNames,
      mediaHere: await readMedia(store, [...collection.media.keys()]),
      existing: ifHere === "update" ? await loadExisting(store, collection) : undefined,
      replay: await replayMemory(),
      tick: async (done, total) => {
        await yieldToMessages();
        signal?.throwIfAborted();
        await onProgress?.({ step: "planning", done, total });
      },
    });
    if (!ifHere) await refuseDecksThatAreHere(store, plan.noteDecks);

    // The point of no return. The caller hears of it first and can still say no; after this the write is one transaction.
    signal?.throwIfAborted();
    await onProgress?.({ step: "writing", done: 0, total: plan.statements.length });
    await store.batch(plan.statements);

    return {
      hasScheduling: collection.hasScheduling,
      decks: await decksWritten(store, plan.decks),
      update: plan.update,
    };
  };
}

/** A note that is already in banki means the file (or a deck of it) was imported before. */
async function refuseDecksThatAreHere(store: Store, noteDecks: [string, string][]) {
  const deckOf = new Map(noteDecks);
  for (let at = 0; at < noteDecks.length; at += GUIDS_PER_QUERY) {
    const guids = noteDecks.slice(at, at + GUIDS_PER_QUERY).map(([guid]) => guid);
    const [found] = await store.all<{ guid: string }>(`SELECT guid FROM note WHERE guid IN (${guids.map(() => "?").join(", ")}) LIMIT 1`, guids);
    if (found) throw new AlreadyHere(deckOf.get(found.guid)!);
  }
}

/** The new decks with the ids SQLite gave them, found by the import's own keys. A deck that was already here has its id. */
async function decksWritten(store: Store, decks: Plan["decks"]): Promise<ImportedDeck[]> {
  const fresh = decks.filter((d) => d.id === undefined);
  const rows = fresh.length === 0 ? [] : await store.all<{ id: number; import_key: string }>(
    `SELECT id, import_key FROM deck WHERE import_key IN (${fresh.map(() => "?").join(", ")})`,
    fresh.map((d) => d.key),
  );
  const ids = new Map(rows.map((r) => [r.import_key, r.id]));
  return decks.map(({ key, ...d }) => ({ ...d, id: d.id ?? ids.get(key)! }));
}
