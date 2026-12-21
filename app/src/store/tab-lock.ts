/**
 * One tab holds the decks on plain `http`, where there is no `navigator.locks` (see ADR 0002).
 *
 * The owner is one record in the `banki` IndexedDB database, beside the SQLite pages. Each write transaction reads it
 * first and aborts if it names another tab. So a tab that lost the decks cannot write, however late it wakes.
 * No timer and no clock takes part in that. A ping over `BroadcastChannel` only decides who may take the decks over.
 * `tab-answer.ts` answers it. This file is the store worker's side, `page-tab.ts` is the page's.
 */
import { StoreLocked } from "./disk";
import { IDB_NAME } from "./sqlite";

/** wa-sqlite's object store and schema (IDBBatchAtomicVFS, version 5). The owner record adds no store to it. */
const BLOCKS = "blocks";
const VERSION = 5;
/** The record's key. It sorts before every file path (they start with `/`), so SQLite never reads it. */
const PATH = " banki-tab";
const KEY = [PATH, 0, 0];
export const CHANNEL = "banki-tab";

/** A live tab answers in a few milliseconds. This long with no answer: it is closed, crashed or asleep. */
const ANSWER_MS = 1500;
/** A tab that sleeps in the middle of a write can hold IndexedDB. After this long, say "another tab". */
const STUCK_MS = 4000;

export type TabMessage = { ping: string } | { pong: string } | { took: string };
/** `gone`: the tab that said goodbye last. */
export type TabName = { id: string; gone: string | null };

const done = (tx: IDBTransaction) =>
  new Promise<void>((ok) => {
    tx.addEventListener("complete", () => ok());
    tx.addEventListener("abort", () => ok());
  });

/** Runs one transaction on the owner record. Rejects with `StoreLocked` when IndexedDB stays busy too long. */
function ownerTx<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (blocks: IDBObjectStore, answer: (value: T) => void) => void): Promise<T> {
  return new Promise<T>((ok, fail) => {
    const tx = db.transaction(BLOCKS, mode);
    const timer = setTimeout(() => {
      tx.abort();
      fail(new StoreLocked());
    }, STUCK_MS);
    let value: T;
    tx.oncomplete = () => (clearTimeout(timer), ok(value));
    tx.onabort = () => (clearTimeout(timer), fail(tx.error ?? new StoreLocked()));
    work(tx.objectStore(BLOCKS), (v) => (value = v));
  });
}

type Owner = { owner: string } | undefined;
const readOwner = (db: IDBDatabase) =>
  ownerTx<string | undefined>(db, "readonly", (blocks, answer) => {
    const get = blocks.get(KEY);
    get.onsuccess = () => answer((get.result as Owner)?.owner);
  });

const openDb = () =>
  new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open(IDB_NAME, VERSION);
    req.onupgradeneeded = () => {
      // The same schema as wa-sqlite makes, so it finds its store whoever comes first.
      req.result.createObjectStore(BLOCKS, { keyPath: ["path", "offset", "version"] }).createIndex("version", ["path", "version"]);
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });

/**
 * The worker's side. `claim` takes the decks, or throws `StoreLocked` when a live tab has them. Call it before
 * SQLite opens. From then on every write transaction on the database checks the owner. `onLost` runs once, when
 * another tab has taken over.
 */
export function workerTab(name: string, onLost: () => void) {
  if (navigator.locks || typeof BroadcastChannel === "undefined" || !name) return null;
  const { id, gone } = JSON.parse(name) as TabName;
  const channel = new BroadcastChannel(CHANNEL);
  let db: IDBDatabase | null = null;
  let lost = false;
  const writing = new Set<Promise<void>>();

  const lose = () => {
    if (lost) return;
    lost = true;
    onLost();
  };
  /** false: another tab has the decks. Waits for this tab's writes first. */
  const check = async () => {
    await Promise.all(writing);
    if (!lost && db && (await readOwner(db)) !== id) lose();
    return !lost;
  };

  const alive = (tab: string) =>
    new Promise<boolean>((answer) => {
      const hear = (e: MessageEvent<TabMessage>) => {
        if ("pong" in e.data && e.data.pong === tab) end(true);
      };
      const ask = () => channel.postMessage({ ping: tab } satisfies TabMessage);
      // Asked again and again: a tab that has just started may not listen yet.
      const again = setInterval(ask, 200);
      const timer = setTimeout(() => end(false), ANSWER_MS);
      const end = (yes: boolean) => {
        clearInterval(again);
        clearTimeout(timer);
        channel.removeEventListener("message", hear);
        answer(yes);
      };
      channel.addEventListener("message", hear);
      ask();
    });

  /** Puts a read of the owner first in every write transaction, so the check and the writes are one step. */
  const fence = () => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, stores, mode, options) {
      const tx = transaction.call(this, stores, mode, options);
      if (this.name !== IDB_NAME || mode !== "readwrite") return tx;
      const get = tx.objectStore(BLOCKS).get(KEY);
      get.onsuccess = () => {
        if ((get.result as Owner)?.owner === id) return;
        lose();
        tx.abort();
      };
      const end = done(tx);
      writing.add(end);
      void end.then(() => writing.delete(end));
      return tx;
    };
  };

  const claim = async () => {
    if (lost) throw new StoreLocked();
    if (db) return;
    const opened = await openDb();
    // Two tabs that start at once both get here. The write below only lets one of them through.
    for (let i = 0; i < 3; i++) {
      const before = await readOwner(opened);
      if (before && before !== gone && (await alive(before))) break;
      const took = await ownerTx<boolean>(opened, "readwrite", (blocks, answer) => {
        const get = blocks.get(KEY);
        get.onsuccess = () => {
          const free = (get.result as Owner)?.owner === before;
          if (free) blocks.put({ path: PATH, offset: 0, version: 0, owner: id });
          answer(free);
        };
      });
      if (!took) continue;
      db = opened;
      fence();
      channel.addEventListener("message", (e: MessageEvent<TabMessage>) => {
        if ("took" in e.data) void check().catch(() => undefined);
      });
      channel.postMessage({ took: id } satisfies TabMessage);
      return;
    }
    opened.close();
    throw new StoreLocked();
  };

  return { claim, check, get lost() { return lost; } };
}
export type WorkerTab = NonNullable<ReturnType<typeof workerTab>>;
