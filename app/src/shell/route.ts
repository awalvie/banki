import { useEffect, useState } from "react";

/** Hash routes, so Back, reload and file:// all work. */
export type Route =
  | { name: "decks" }
  | { name: "import" }
  | { name: "deck"; id: number }
  | { name: "review"; id: number }
  | { name: "done" };

const toId = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);

/** Read a hash like `#/deck/3`. Anything it does not know is Decks. */
export function parseRoute(hash: string): Route {
  const [name, arg] = hash.replace(/^#/, "").split("/").filter(Boolean);
  const id = toId(arg);
  switch (name) {
    case "import":
      return { name: "import" };
    case "deck":
    case "review":
      return id === null ? { name: "decks" } : { name, id };
    case "done":
      return { name: "done" };
    default:
      return { name: "decks" };
  }
}

/** Review and Done fill the window and hide the nav. */
export const hidesNav = (route: Route) => route.name === "review" || route.name === "done";

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parseRoute(hash);
}

export const go = (path: string) => {
  location.hash = path;
};
