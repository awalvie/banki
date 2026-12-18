import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createEngine, type Card, type CardText, type Deck, type DeletedCard, type Engine } from "../engine";
import { openAppStore } from "../store/client";
import type { StoreMode } from "../store/protocol";

/** The card calls. A write also refreshes the deck list, so the counts stay true. */
export type Cards = {
  list: (deckId: number, query: string) => Promise<Card[]>;
  get: (id: number) => Promise<Card | null>;
  add: (deckId: number, text: CardText) => Promise<Card>;
  edit: (id: number, text: CardText) => Promise<Card>;
  remove: (id: number) => Promise<DeletedCard>;
};

type EngineState = {
  status: "loading" | "error" | "ready";
  decks: Deck[];
  /** Where the data lives. null until the store is open. */
  mode: StoreMode | null;
  /** Run one engine call, then read the deck list again. Gives back the deck the call returned. */
  change: (run: (engine: Engine) => Promise<Deck>) => Promise<Deck>;
  /** null until the store is open. */
  cards: Cards | null;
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

  const cards = useMemo<Cards | null>(() => {
    if (!engine) return null;
    const refresh = async () => setDecks(await engine.listDecks());
    const after = async <T,>(write: Promise<T>) => {
      const result = await write;
      await refresh();
      return result;
    };
    return {
      list: (deckId, query) => engine.listCards(deckId, query),
      get: (id) => engine.getCard(id),
      add: (deckId, text) => after(engine.addCard(deckId, text)),
      edit: (id, text) => after(engine.editCard(id, text)),
      remove: async (id) => {
        const deleted = await after(engine.deleteCard(id));
        return { undo: () => after(deleted.undo()) };
      },
    };
  }, [engine]);

  const value: EngineState = { status: open.status, decks, mode: open.status === "ready" ? open.mode : null, change, cards };
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}
