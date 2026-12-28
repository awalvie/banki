import { uuid } from "../crypto";
import { readApkg, type ReadOptions } from "../apkg/read-apkg";
import type { Clock } from "../engine";
import type { Store } from "../store";
import { AlreadyHere } from "./errors";
import { replayMemory } from "./memory";
import { readMedia } from "../media";
import { loadSettings } from "../settings";
import { loadExisting, renameDeleted, setAside } from "./existing";
import { planImport, type Plan } from "./plan";
import type { ImportedDeck, ImportMade, Importer } from "./types";
import type { ReadNote } from "../apkg/types";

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
  return async (bytes, { onProgress, signal, ifHere, into, look }) => {
    await checkRoom?.(bytes.byteLength);
    // Also sets the hour a day starts, which the dates of the cards need: this can run in a worker.
    const settings = await loadSettings(store);
    const collection = await readApkg(bytes, { openStore: openFile, onProgress, signal });
    signal?.throwIfAborted();
    collection.notes = uniqueGuids(collection.notes);

    const [{ decks: existingDecks }] = await store.all<{ decks: number }>("SELECT COUNT(*) AS decks FROM live_deck");
    const now = clock.now();
    // The new decks carry this key, so they are found again by it, whatever ids they got and whoever else writes.
    const importKey = uuid();
    const topNames = (await store.all<{ name: string }>("SELECT name FROM live_deck WHERE parent_id IS NULL")).map((d) => d.name);
    const existing = ifHere === "update" || into !== undefined ? await loadExisting(store, collection) : undefined;
    const target = existing?.decks.find((d) => d.id === into);
    if (into !== undefined && !target) throw new Error("There is no deck with that id.");
    const plan = await planImport(collection, {
      now,
      importKey,
      existingDecks,
      keepBoth: ifHere === "keepBoth" ? { deckNames: topNames } : undefined,
      taken: topNames,
      mediaHere: await readMedia(store, [...collection.media.keys()]),
      existing,
      into: target,
      replay: await replayMemory(),
      settings,
      tick: async (done, total) => {
        await yieldToMessages();
        signal?.throwIfAborted();
        await onProgress?.({ step: "planning", done, total });
      },
    });
    if (!existing && !ifHere) await refuseDecksThatAreHere(store, plan.noteDecks);

    if (look) {
      const decks = plan.decks.map(({ key, ...d }) => ({ ...d, id: d.id ?? 0 }));
      return { hasScheduling: collection.hasScheduling, decks, update: plan.update, cards: plan.cards };
    }

    // "Keep both" gives new guids, so it cannot meet a note in a deleted deck.
    const aside = ifHere === "keepBoth" ? [] : await setAside(store, collection.notes.map((n) => n.guid));
    const made = plan.decks.filter((d) => d.id === undefined).map((d) => d.name);
    const statements = [...aside, ...(await renameDeleted(store, made)), ...plan.statements];

    // The point of no return. The caller hears of it first and can still say no; after this the write is one transaction.
    signal?.throwIfAborted();
    await onProgress?.({ step: "writing", done: 0, total: statements.length });
    await store.batch(statements);

    const decks = await decksWritten(store, plan.decks);
    // An update that changed rows that were there cannot be taken back (ADR 0017).
    const added = !existing ? await madeBy(store, decks.map((d) => d.id), plan.media)
      : target && existing.notes.size === 0 ? { decks: [], cards: await cardsOf(store, collection.notes.map((n) => n.guid)), media: plan.media }
      : undefined;
    return { hasScheduling: collection.hasScheduling, decks, made: added, update: plan.update };
  };
}

/** What a new import added: its decks are new, so their cards are its cards. */
async function madeBy(store: Store, decks: number[], media: string[]): Promise<ImportMade> {
  const cards = await store.all<{ id: number }>("SELECT id FROM card WHERE deck_id IN (SELECT value FROM json_each(?))", [JSON.stringify(decks)]);
  return { decks, cards: cards.map((c) => c.id), media };
}

/** The cards of these notes. */
async function cardsOf(store: Store, guids: string[]): Promise<number[]> {
  const cards = await store.all<{ id: number }>("SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE note.guid IN (SELECT value FROM json_each(?))", [JSON.stringify(guids)]);
  return cards.map((c) => c.id);
}

/**
 * banki tells notes apart by guid. Anki does too, but a file can hold one guid twice. The later note gets
 * the guid with its own id added, the same at every import, so "Update it" finds it again.
 */
function uniqueGuids(notes: ReadNote[]): ReadNote[] {
  const seen = new Set<string>();
  return [...notes].sort((a, b) => a.id - b.id).map((n) => {
    const guid = seen.has(n.guid) ? `${n.guid}~${n.id}` : n.guid;
    seen.add(guid);
    return guid === n.guid ? n : { ...n, guid };
  });
}

/** A note in a live deck means the file (or a deck of it) was imported before. A deleted deck does not count. */
async function refuseDecksThatAreHere(store: Store, noteDecks: [string, string][]) {
  const deckOf = new Map(noteDecks);
  for (let at = 0; at < noteDecks.length; at += GUIDS_PER_QUERY) {
    const guids = noteDecks.slice(at, at + GUIDS_PER_QUERY).map(([guid]) => guid);
    const [found] = await store.all<{ guid: string }>(`SELECT note.guid FROM note JOIN card ON card.note_id = note.id JOIN live_deck ON live_deck.id = card.deck_id WHERE note.guid IN (${guids.map(() => "?").join(", ")}) LIMIT 1`, guids);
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
