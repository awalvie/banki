import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { DeckNode, Engine } from "../../app/src/engine";
import { startEngine } from "./engine";

type Ctx = { engine: Engine | null; decks: DeckNode[]; error: string | null; refresh: () => Promise<void> };
const Context = createContext<Ctx>({ engine: null, decks: [], error: null, refresh: async () => {} });
export const useEngine = () => useContext(Context);

/** Starts the engine once and keeps the deck list. A screen calls `refresh` after a write. */
export function EngineProvider({ children }: { children: ReactNode }) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    startEngine().then(
      async (e) => {
        setDecks(await e.listDecks());
        setEngine(e);
      },
      (e) => setError(String(e)),
    );
  }, []);

  const refresh = useCallback(async () => {
    if (engine) setDecks(await engine.listDecks());
  }, [engine]);

  return <Context.Provider value={{ engine, decks, error, refresh }}>{children}</Context.Provider>;
}
