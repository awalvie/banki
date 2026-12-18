import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createEngine, type CoverId, type Deck, type Engine } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";

type EngineState = {
  status: "loading" | "error" | "ready";
  decks: Deck[];
  /** Where the data lives. null until the store is open. */
  mode: StoreMode | null;
  createDeck: (name: string) => Promise<Deck>;
  renameDeck: (id: number, name: string) => Promise<void>;
  setCover: (id: number, cover: { cover: CoverId; emoji: string }) => Promise<void>;
  setNewPerDay: (id: number, count: number) => Promise<void>;
  deleteDeck: (id: number) => Promise<void>;
  undeleteDeck: (id: number) => Promise<void>;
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
  const createDeck = useCallback(async (name: string) => {
    if (!engine) throw new Error("The decks are not open yet.");
    const deck = await engine.createDeck(name);
    setDecks(await engine.listDecks());
    return deck;
  }, [engine]);

  /** Run one engine call, then read the deck list again. */
  const change = useCallback(async (run: (engine: Engine) => Promise<unknown>) => {
    if (!engine) throw new Error("The decks are not open yet.");
    await run(engine);
    setDecks(await engine.listDecks());
  }, [engine]);

  const value: EngineState = {
    status: open.status,
    decks,
    mode: open.status === "ready" ? open.mode : null,
    createDeck,
    renameDeck: (id, name) => change((e) => e.renameDeck(id, name)),
    setCover: (id, cover) => change((e) => e.setCover(id, cover)),
    setNewPerDay: (id, count) => change((e) => e.setNewPerDay(id, count)),
    deleteDeck: (id) => change((e) => e.deleteDeck(id)),
    undeleteDeck: (id) => change((e) => e.undeleteDeck(id)),
  };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
