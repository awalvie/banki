import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createEngine, flatDecks, type CardFilter, type DeckNode, type Engine, type FlatDeck, type Run } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";
import { toast } from "sonner";
import { noteChange, noteRatings } from "./backup-state";
import { download } from "./download";
import { backupFileName } from "./format";

/** `more`: that many new cards past today's limit. `ahead`: the reviews due tomorrow. `these`: the cards of a search and its filters. */
export type RunKind = { more?: number; ahead?: boolean; these?: { query: string; filter: CardFilter } };

type EngineState = {
  /** `locked`: another tab has the decks, from the start or since it took them over. */
  status: "loading" | "locked" | "error" | "ready";
  /** The top decks, each with its sub-decks in `children`. */
  decks: DeckNode[];
  /** Every deck in one list, a parent before its sub-decks, with the full name in `path`. */
  flat: FlatDeck[];
  /** Where the data lives. null until the store is open. */
  mode: StoreMode | null;
  /** The engine, for reads. null until the store is open. */
  engine: Engine | null;
  /** Run one engine write, then read the deck list again. Gives back what the write returned. */
  change: <T>(run: (engine: Engine) => Promise<T>) => Promise<T>;
  /** Counts the writes. A screen that lists cards reads them again when this changes. */
  changes: number;
  /** Calls `listener` after each write through `change`, ratings too. Gives back a function that stops it. */
  onWrite: (listener: () => void) => () => void;
  /** Read the decks and every list again: rows came from elsewhere. */
  refresh: () => Promise<void>;
  /** Drop the review run, when its decks are taken away. */
  forgetRun: () => void;
  /** Read the deck counts again. Ratings and a new day change them, and neither is a write that `change` sees. */
  refreshDecks: () => Promise<void>;
  /**
   * Replace all data with a backup, then show the decks. Works also on the error screen, when the store is open but the decks are not.
   * null when there is no store to write to (still loading, or the store would not open).
   */
  restore: ((bytes: Uint8Array) => Promise<void>) | null;
  /** Saves old decks that are not in the list (see `store/stray.ts`) to a file. null when there are none. */
  saveStray: (() => Promise<void>) | null;
  /** The review run that Review and Done show. Kept here so Done can undo the last rating. */
  run: Run | null;
  /**
   * Start a run of a deck (or what `kind` asks for) and keep it as `run`.
   * Gives the run back, or null after a toast when it cannot start. The screen decides where to go (see `useStudy`).
   */
  startRun: (deckId: number, kind?: RunKind) => Promise<Run | null>;
};

const EngineContext = createContext<EngineState | null>(null);

export const useEngine = () => {
  const value = useContext(EngineContext);
  if (!value) throw new Error("useEngine needs an EngineProvider");
  return value;
};

type Open =
  | { status: "loading" }
  | { status: "locked" }
  /** `rescue` replaces the data with a backup when the store is open but the decks would not load. */
  | { status: "error"; rescue: ((bytes: Uint8Array) => Promise<void>) | null }
  | { status: "ready"; engine: Engine; mode: StoreMode };

type Opened = Awaited<ReturnType<typeof openAppStore>>;

/** The engine on an open store, and the deck list it starts with. */
async function begin({ store, importer, backup, exporter }: Opened) {
  const engine = await createEngine({ store, clock: { now: () => Date.now() }, importer, backup, exporter });
  return { engine, list: await engine.listDecks() };
}

/** Opens the store and the engine, then hands the deck list to the screens. */
export function EngineProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>({ status: "loading" });
  const [stray, setStray] = useState<Opened["stray"]>(null);
  const [decks, setDecks] = useState<DeckNode[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      let opened: Opened | null = null;
      try {
        opened = await openAppStore();
        const { engine, list } = await begin(opened);
        if (!live) return;
        setDecks(list);
        setStray(opened.stray);
        setOpen({ status: "ready", engine, mode: opened.mode });
        opened.onLost(() => {
          setDecks([]);
          setStray(null);
          setOpen({ status: "locked" });
        });
      } catch (e) {
        // A second tab is not a fault.
        const locked = e instanceof Error && e.name === "StoreLocked";
        if (!locked) console.error(e);
        if (!live) return;
        const store = opened;
        const rescue = store && (async (bytes: Uint8Array) => {
          await store.backup.restore(bytes);
          const { engine, list } = await begin(store);
          setDecks(list);
          setOpen({ status: "ready", engine, mode: store.mode });
        });
        setOpen(locked ? { status: "locked" } : { status: "error", rescue });
      }
    })();
    return () => { live = false; };
  }, []);

  const engine = open.status === "ready" ? open.engine : null;
  // The nav dot and the Decks line watch decks and cards, not ratings.
  useEffect(() => engine?.onContentChange(noteChange), [engine]);
  // A rating changes no card. Many of them are still progress to lose, so they are counted when the deck counts are read.
  useEffect(() => {
    if (engine) void noteRatings(engine.ratingsSince).catch((e) => console.error(e));
  }, [engine, decks]);
  const [changes, setChanges] = useState(0);
  const change = useCallback(async <T,>(run: (engine: Engine) => Promise<T>) => {
    if (!engine) throw new Error("The decks are not open yet.");
    const result = await run(engine);
    setDecks(await engine.listDecks());
    setChanges((n) => n + 1);
    writes.current.forEach((listener) => listener());
    return result;
  }, [engine]);

  const writes = useRef(new Set<() => void>());
  const onWrite = useCallback((listener: () => void) => {
    writes.current.add(listener);
    return () => void writes.current.delete(listener);
  }, []);

  const refresh = useCallback(async () => {
    if (!engine) return;
    setDecks(await engine.listDecks());
    setChanges((n) => n + 1);
  }, [engine]);

  const refreshDecks = useCallback(async () => {
    if (engine) setDecks(await engine.listDecks());
  }, [engine]);

  const restore = engine ? (bytes: Uint8Array) => change((e) => e.restore(bytes)) : open.status === "error" ? open.rescue : null;

  const saveStray = stray && (async () => {
    try {
      download(await stray.file(), backupFileName(Date.now()).replace("backup", "other-decks"));
      await stray.saved();
      setStray(null);
      toast("Backup saved.");
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't make the backup.");
    }
  });

  const [run, setRun] = useState<Run | null>(null);
  const startRun = useCallback(async (deckId: number, { more, ahead, these }: RunKind = {}) => {
    if (!engine) throw new Error("The decks are not open yet.");
    try {
      const next = await (these
        ? engine.studyThese(deckId, these.query, these.filter)
        : more ? engine.studyMore(deckId, more) : ahead ? engine.studyAhead(deckId) : engine.startRun(deckId));
      setRun(next);
      return next;
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't start the review.");
      return null;
    }
  }, [engine]);

  const forgetRun = useCallback(() => setRun(null), []);

  const flat = useMemo(() => flatDecks(decks), [decks]);
  const value: EngineState = { status: open.status, decks, flat, mode: open.status === "ready" ? open.mode : null, engine, change, changes, onWrite, refresh, forgetRun, refreshDecks, restore, saveStray, run, startRun };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
