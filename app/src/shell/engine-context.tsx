import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createEngine, type Deck, type Engine } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";

type EngineState = {
  status: "loading" | "error" | "ready";
  decks: Deck[];
  /** Where the data lives. null until the store is open. */
  mode: StoreMode | null;
  /** Run one engine call, then read the deck list again. Gives back the deck the call returned. */
  change: (run: (engine: Engine) => Promise<Deck>) => Promise<Deck>;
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
  const change = useCallback(async (run: (engine: Engine) => Promise<Deck>) => {
    if (!engine) throw new Error("The decks are not open yet.");
    const deck = await run(engine);
    setDecks(await engine.listDecks());
    return deck;
  }, [engine]);

  const value: EngineState = { status: open.status, decks, mode: open.status === "ready" ? open.mode : null, change };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
