import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createEngine, type Deck, type Engine, type Run } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";
import { toast } from "sonner";
import { go, replace } from "./route";

type EngineState = {
  status: "loading" | "error" | "ready";
  decks: Deck[];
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
   * Start a run of a deck, or of `more` new cards past today's limit, and open Review.
   * A run with nothing to show opens Done. `replace` takes the place of the screen in history.
   * A failure shows a toast.
   */
  study: (deckId: number, options?: { more?: number; replace?: boolean }) => Promise<void>;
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
  const [decks, setDecks] = useState<Deck[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { store, mode } = await openAppStore();
        const engine = await createEngine({ store, clock: { now: () => Date.now() } });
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
    setDecks(await engine.listDecks());
    setChanges((n) => n + 1);
    return result;
  }, [engine]);

  const [run, setRun] = useState<Run | null>(null);
  const study = useCallback(async (deckId: number, { more, replace: swap = false }: { more?: number; replace?: boolean } = {}) => {
    if (!engine) throw new Error("The decks are not open yet.");
    try {
      const next = more ? await engine.studyMore(deckId, more) : await engine.startRun(deckId);
      setRun(next);
      (swap ? replace : go)(next.current() ? { name: "review", id: deckId } : { name: "done" });
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't start the review.");
    }
  }, [engine]);

  const value: EngineState = { status: open.status, decks, mode: open.status === "ready" ? open.mode : null, engine, change, changes, run, study };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
