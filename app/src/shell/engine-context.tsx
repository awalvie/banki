import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createEngine, type Deck, type Engine } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";

type Value = {
  decks: Deck[];
  /** Where the data lives. null until the store is open. */
  mode: StoreMode | null;
  status: "loading" | "error" | "ready";
  createDeck: (name: string) => Promise<Deck>;
};

const Ctx = createContext<Value | null>(null);

export const useEngine = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useEngine needs an EngineProvider");
  return v;
};

type State = { status: "loading" } | { status: "error" } | { status: "ready"; engine: Engine; mode: StoreMode };

/** Opens the store and the engine, then hands the deck list to the screens. */
export function EngineProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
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
        setState({ status: "ready", engine, mode });
      } catch (e) {
        console.error(e);
        if (live) setState({ status: "error" });
      }
    })();
    return () => { live = false; };
  }, []);

  const engine = state.status === "ready" ? state.engine : null;
  const createDeck = useCallback(async (name: string) => {
    const deck = await engine!.createDeck(name);
    setDecks(await engine!.listDecks());
    return deck;
  }, [engine]);

  const value: Value = { decks, mode: state.status === "ready" ? state.mode : null, status: state.status, createDeck };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
