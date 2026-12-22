import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import type { DeckNode, Engine } from "../../app/src/engine";
import { noteChange, noteRatings } from "./backup-state";
import { rescueEngine, startEngine } from "./engine";
import { removeLeftovers } from "./files";

type Ctx = {
  status: "loading" | "error" | "ready";
  /** null until the database is open. */
  engine: Engine | null;
  decks: DeckNode[];
  /** Reads the deck list again: ratings and a new day change the counts. */
  refresh: () => Promise<void>;
  /** Runs one engine write, then reads the deck list again. */
  change: <T>(run: (engine: Engine) => Promise<T>) => Promise<T>;
  /** Replaces all data with a backup. Works also when the database cannot be opened. */
  restore: (bytes: Uint8Array) => Promise<void>;
};

const Context = createContext<Ctx | null>(null);
export const useEngine = () => useContext(Context)!;

/** Starts the engine once and keeps the deck list. */
export function EngineProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Ctx["status"]>("loading");
  const [engine, setEngine] = useState<Engine | null>(null);
  const [decks, setDecks] = useState<DeckNode[]>([]);

  const open = useCallback(async (next: Engine) => {
    setDecks(await next.listDecks());
    setEngine(next);
    setStatus("ready");
  }, []);

  useEffect(() => {
    removeLeftovers();
    startEngine()
      .then(open)
      .catch((e) => {
        console.error(e);
        setStatus("error");
      });
  }, [open]);
  useEffect(() => engine?.onContentChange(noteChange), [engine]);
  // A rating changes no card. Many of them are still progress to lose, so they are counted when the deck counts are read.
  useEffect(() => {
    if (engine) void noteRatings(engine.ratingsSince).catch((e) => console.error(e));
  }, [engine, decks]);

  const refresh = useCallback(async () => {
    if (engine) setDecks(await engine.listDecks());
  }, [engine]);

  // A new study day starts at 4 am: an app that comes back to the front reads the counts again.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => state === "active" && void refresh());
    return () => sub.remove();
  }, [refresh]);

  const change = useCallback(
    async <T,>(run: (engine: Engine) => Promise<T>) => {
      if (!engine) throw new Error("The decks are not open yet.");
      const result = await run(engine);
      setDecks(await engine.listDecks());
      return result;
    },
    [engine],
  );

  const restore = useCallback(
    async (bytes: Uint8Array) => {
      if (engine) await change((e) => e.restore(bytes));
      else await open(await rescueEngine(bytes));
    },
    [engine, change, open],
  );

  return <Context.Provider value={{ status, engine, decks, refresh, change, restore }}>{children}</Context.Provider>;
}
