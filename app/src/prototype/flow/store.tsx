import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { readHash } from "./router";

export type CoverId = "sun" | "mist" | "peach";
export type Card = { front: string; back: string; next: string };
export type Deck = {
  id: string;
  name: string;
  emoji: string;
  cover: CoverId;
  total: number;
  due: number;
  fresh: number;
  perDay: number;
  cards: Card[];
};
export type Theme = "light" | "dark" | "system";
export type Mode = "seed" | "empty" | "idle";

// Sample data: docs/design/content.md. Cards for the two other decks are only here so the
// prototype can walk them (marked in the report).
const seed = (): Deck[] => [
  {
    id: "norsk", name: "Norsk ord", emoji: "🇳🇴", cover: "sun", total: 1240, due: 6, fresh: 10, perDay: 10,
    cards: [
      { front: "huske", back: "to remember", next: "today" },
      { front: "kanskje", back: "maybe", next: "in 3 days" },
      { front: "selvfølgelig", back: "of course", next: "today" },
      { front: "å glede seg til", back: "to look forward to", next: "new" },
      { front: "vanskelig", back: "difficult", next: "in 5 days" },
    ],
  },
  {
    id: "capitals", name: "World capitals", emoji: "🌍", cover: "mist", total: 197, due: 12, fresh: 0, perDay: 10,
    cards: [
      { front: "Norway", back: "Oslo", next: "today" },
      { front: "Japan", back: "Tokyo", next: "in 3 days" },
      { front: "Kenya", back: "Nairobi", next: "today" },
    ],
  },
  {
    id: "go", name: "Go stdlib", emoji: "🐹", cover: "peach", total: 86, due: 0, fresh: 5, perDay: 10,
    cards: [
      { front: "io.Reader", back: "reads bytes into a slice", next: "new" },
      { front: "context.Context", back: "carries deadlines and cancel signals", next: "new" },
      { front: "sync.WaitGroup", back: "waits for goroutines to finish", next: "in 3 days" },
    ],
  },
];

const idle = (): Deck[] => seed().map((d) => ({ ...d, due: 0, fresh: d.id === "go" ? 5 : 0 }));

export type Session = {
  deckId: string;
  n: number; // cards in this demo run
  done: number;
  total: number; // the full count shown on Done
  more: boolean;
  again: number; // Again presses: the card comes back later in the run
  history: { due: number; fresh: number; again?: boolean; rating?: string; card?: string }[];
};

export type Store = ReturnType<typeof useStoreValue>;

function initialDecks(): Deck[] {
  const h = readHash();
  if (h.startsWith("/decks/empty")) return [];
  if (h.startsWith("/decks/idle")) return idle();
  return seed();
}

function useStoreValue() {
  const [decks, setDecks] = useState<Deck[]>(initialDecks);
  const [session, setSession] = useState<Session | null>(null);
  const [origin, setOrigin] = useState("/decks");
  const [theme, setThemeState] = useState<Theme>(document.documentElement.dataset.theme === "dark" ? "dark" : "light");

  const reset = useCallback((mode: Mode) => {
    setDecks(mode === "empty" ? [] : mode === "idle" ? idle() : seed());
    setSession(null);
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
      if (dark) document.documentElement.dataset.theme = "dark";
      else delete document.documentElement.dataset.theme;
    };
    apply();
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  const patch = useCallback((id: string, f: (d: Deck) => Deck) => setDecks((ds) => ds.map((d) => (d.id === id ? f(d) : d))), []);

  return useMemo(() => {
    const deck = (id: string) => decks.find((d) => d.id === id);
    const dueToday = decks.reduce((n, d) => n + d.due, 0);

    const startSession = (deckId: string, opts: { done?: number; more?: boolean } = {}) => {
      const d = deck(deckId);
      if (!d) return;
      const more = !!opts.more;
      const n = more ? 10 : d.due > 0 ? d.due : Math.max(1, d.fresh);
      setSession({ deckId, n, done: opts.done ?? 0, total: n, more, again: 0, history: [] });
    };

    const rate = (again = false, meta: { rating?: string; card?: string } = {}) => {
      if (!session) return false;
      const d = deck(session.deckId);
      if (!d) return false;
      if (again) {
        setSession({ ...session, again: session.again + 1, history: [...session.history, { due: d.due, fresh: d.fresh, again: true, ...meta }] });
        return false;
      }
      const history = [...session.history, { due: d.due, fresh: d.fresh, ...meta }];
      const done = session.done + 1;
      const finished = done >= session.n;
      patch(d.id, (x) =>
        finished && !session.more
          ? { ...x, due: 0, fresh: 0 }
          : x.due > 0
            ? { ...x, due: x.due - 1 }
            : { ...x, fresh: Math.max(0, x.fresh - 1) },
      );
      setSession({ ...session, done, history });
      return finished;
    };

    const undo = () => {
      if (!session || session.history.length === 0) return null;
      const prev = session.history[session.history.length - 1];
      if (prev) patch(session.deckId, (x) => ({ ...x, due: prev.due, fresh: prev.fresh }));
      setSession({
        ...session,
        done: prev?.again ? session.done : session.done - 1,
        again: prev?.again ? session.again - 1 : session.again,
        history: session.history.slice(0, -1),
      });
      return { rating: prev.rating, card: prev.card };
    };

    const addDeck = (name: string, id = name.toLowerCase().replace(/\W+/g, "-")): Deck => {
      const covers: CoverId[] = ["sun", "mist", "peach"];
      const d: Deck = { id, name, emoji: "📚", cover: covers[decks.length % 3], total: 0, due: 0, fresh: 0, perDay: 10, cards: [] };
      setDecks((ds) => [...ds, d]);
      return d;
    };

    const addNorsk = (copy: boolean) => {
      const base = seed()[0];
      if (decks.some((d) => d.id === "norsk") && !copy) return;
      const id = decks.some((d) => d.id === "norsk") ? "norsk-2" : "norsk";
      setDecks((ds) => [...ds, { ...base, id, name: copy ? "Norsk ord (2)" : base.name }]);
    };

    const setTheme = (t: Theme) => setThemeState(t);

    const addCard = (deckId: string, c: { front: string; back: string }) =>
      patch(deckId, (d) => ({ ...d, total: d.total + 1, fresh: d.fresh + 1, cards: [{ ...c, next: "new" }, ...d.cards] }));
    const editCard = (deckId: string, i: number, c: { front: string; back: string }) =>
      patch(deckId, (d) => ({ ...d, cards: d.cards.map((x, j) => (j === i ? { ...x, ...c } : x)) }));
    const deleteCard = (deckId: string, i: number) => {
      const d = deck(deckId);
      const card = d?.cards[i];
      if (!d || !card) return;
      patch(deckId, (x) => ({ ...x, total: x.total - 1, cards: x.cards.filter((_, j) => j !== i) }));
      toast("Card deleted", {
        action: { label: "Undo", onClick: () => patch(deckId, (x) => ({ ...x, total: x.total + 1, cards: [...x.cards.slice(0, i), card, ...x.cards.slice(i)] })) },
      });
    };

    const deleteDeck = (id: string) => {
      const d = deck(id);
      if (!d) return;
      const at = decks.indexOf(d);
      setDecks((ds) => ds.filter((x) => x.id !== id));
      toast(`Deleted ${d.name}`, {
        action: { label: "Undo", onClick: () => setDecks((ds) => [...ds.slice(0, at), d, ...ds.slice(at)]) },
      });
    };

    return {
      decks, deck, dueToday, session, origin, setOrigin, theme, setTheme, reset, patch,
      startSession, rate, undo, addDeck, addNorsk, addCard, editCard, deleteCard, deleteDeck,
    };
  }, [decks, session, origin, theme, patch]);
}

const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const v = useStoreValue();
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("no store");
  return v;
}

export const fmt = (n: number) => n.toLocaleString("en-US");
export const counts = (d: Deck) =>
  d.due === 0 && d.fresh === 0 ? "Nothing due" : d.due === 0 ? `Nothing due · ${d.fresh} new` : `${d.due} due · ${d.fresh} new`;
