import { useEffect, useState } from "react";

/** Hash routes, so Back, reload and file:// all work. */
export const readHash = () => location.hash.slice(1) || "/decks";

export function useHash() {
  const [h, setH] = useState(readHash);
  useEffect(() => {
    const on = () => setH(readHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

export const go = (path: string) => {
  location.hash = path;
};

/** Change the address without a new history entry. */
export const replace = (path: string) => {
  history.replaceState(null, "", `${location.pathname}${location.search}#${path}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};
