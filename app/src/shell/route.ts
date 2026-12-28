import { useEffect, useState } from "react";

/** Hash routes, so Back, reload and file:// all work. */
export type Route =
  | { name: "decks" }
  | { name: "import" }
  /** The choices for the whole app. */
  | { name: "settings" }
  /** Progress of one deck and its sub-decks, or of all decks. */
  | { name: "progress"; id?: number }
  /** Paste a list, or open a CSV. */
  | { name: "list"; /** The deck the cards go in. Not set: you choose it there. */ deck?: number }
  /** The result of an import. */
  | { name: "imported" }
  | { name: "deck"; id: number; /** The card editor: `new` to add, or a card id to edit. */ card?: "new" | number }
  | { name: "review"; id: number }
  /** A deck as a plain page to print. */
  | { name: "print"; id: number }
  | { name: "done" };

const toId = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);

/** Read a hash like `#/deck/3`. Anything it does not know is Decks. */
export function parseRoute(hash: string): Route {
  const [name, arg, sub, subArg] = hash.replace(/^#/, "").split("/").filter(Boolean);
  const id = toId(arg);
  switch (name) {
    case "import":
      return { name: arg === "list" ? "list" : "import" };
    case "imported":
      return { name: "imported" };
    case "settings":
      return { name: "settings" };
    case "progress":
      return id === null ? { name } : { name, id };
    case "deck": {
      if (id === null) return { name: "decks" };
      if (sub === "import") return { name: "list", deck: id };
      if (sub === "add") return { name, id, card: "new" };
      const card = toId(subArg);
      return sub === "card" && card !== null ? { name, id, card } : { name, id };
    }
    case "print":
      return id === null ? { name: "decks" } : { name, id };
    case "review":
      return id === null ? { name: "decks" } : { name, id };
    case "done":
      return { name: "done" };
    default:
      return { name: "decks" };
  }
}

/** Review, Done and the page to print fill the window and hide the nav. */
export const hidesNav = (route: Route) => route.name === "review" || route.name === "done" || route.name === "print";

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parseRoute(hash);
}

/** The address of a screen, for a link or for `go`: `#/deck/3/card/7`. */
export function href(route: Route): string {
  switch (route.name) {
    case "decks":
    case "import":
    case "imported":
    case "settings":
    case "done":
      return `#/${route.name}`;
    case "list":
      return route.deck === undefined ? "#/import/list" : `#/deck/${route.deck}/import`;
    case "progress":
      return route.id === undefined ? "#/progress" : `#/progress/${route.id}`;
    case "review":
      return `#/review/${route.id}`;
    case "print":
      return `#/print/${route.id}`;
    case "deck":
      if (route.card === undefined) return `#/deck/${route.id}`;
      return route.card === "new" ? `#/deck/${route.id}/add` : `#/deck/${route.id}/card/${route.card}`;
  }
}

/** The bits of `window` that moving between screens needs. */
type Win = {
  location: { hash: string; replace(url: string): void };
  history: { state: unknown; back(): void; replaceState(state: unknown, unused: string): void };
};

const isOurs = (state: unknown) => typeof state === "object" && state !== null && "banki" in state;

/** Moving between screens. `win` is a function so tests can hand over a fake. */
export function makeNav(win: () => Win) {
  return {
    /** Open a screen, as a new history entry that we mark as ours. */
    go(route: Route) {
      const w = win();
      w.location.hash = href(route);
      w.history.replaceState({ banki: true }, "");
    },
    /** Open a screen in place of this one. */
    replace(route: Route) {
      const w = win();
      // The mark stays, so that `leave` still goes back to what is behind.
      const ours = isOurs(w.history.state);
      w.location.replace(href(route));
      if (ours) w.history.replaceState({ banki: true }, "");
    },
    /**
     * Close a screen that `go` opened (the card editor): Back, so Back does not meet the same screen twice.
     * Opened by a link or a reload, there is nothing of ours behind it, so open `route` in its place.
     */
    leave(route: Route) {
      const w = win();
      if (isOurs(w.history.state)) w.history.back();
      else w.location.replace(href(route));
    },
  };
}

export const { go, replace, leave } = makeNav(() => window);
