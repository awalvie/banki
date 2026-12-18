import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createEngine, flatDecks, type DeckNode, type Engine, type FlatDeck, type Run } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";
import { toast } from "sonner";
import { noteChange } from "./backup-state";

type EngineState = {
  status: "loading" | "error" | "ready";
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
  /** The review run that Review and Done show. Kept here so Done can undo the last rating. */
  run: Run | null;
  /**
   * Start a run of a deck, or of `more` new cards past today's limit, and keep it as `run`.
   * Gives the run back, or null after a toast when it cannot start. The screen decides where to go (see `useStudy`).
   */
  startRun: (deckId: number, more?: number) => Promise<Run | null>;
};

const EngineContext = createContext<EngineState | null>(null);

export const useEngine = () => {
  const value = useContext(EngineContext);
  if (!value) throw new Error("useEngine needs an EngineProvider");
  return value;
};

type Open = { status: "loading" } | { status: "error" } | { status: "ready"; engine: Engine; mode: StoreMode };

/** Opens the store and the engine, then hands the deck list to the screens. */
export function EngineProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>({ status: "loading" });
  const [decks, setDecks] = useState<DeckNode[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { store, mode, importer, backup } = await openAppStore();
        const engine = await createEngine({ store, clock: { now: () => Date.now() }, importer, backup });
        const list = await engine.listDecks();
        if (!live) return;
        setDecks(list);
        setOpen({ status: "ready", engine, mode });
      } catch (e) {
        console.error(e);
        if (live) setOpen({ status: "error" });
      }
    })();
    return () => { live = false; };
  }, []);

  const engine = open.status === "ready" ? open.engine : null;
  const [changes, setChanges] = useState(0);
  const change = useCallback(async <T,>(run: (engine: Engine) => Promise<T>) => {
    if (!engine) throw new Error("The decks are not open yet.");
    const result = await run(engine);
    noteChange();
    setDecks(await engine.listDecks());
    setChanges((n) => n + 1);
    return result;
  }, [engine]);

  const [run, setRun] = useState<Run | null>(null);
  const startRun = useCallback(async (deckId: number, more?: number) => {
    if (!engine) throw new Error("The decks are not open yet.");
    try {
      const next = more ? await engine.studyMore(deckId, more) : await engine.startRun(deckId);
      setRun(next);
      return next;
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't start the review.");
      return null;
    }
  }, [engine]);

  const flat = useMemo(() => flatDecks(decks), [decks]);
  const value: EngineState = { status: open.status, decks, flat, mode: open.status === "ready" ? open.mode : null, engine, change, changes, run, startRun };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
