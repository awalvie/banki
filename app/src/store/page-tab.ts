/** The page's side of `tab-lock.ts`: it names the tab, answers for it, and says when it leaves or wakes. */
import AnswerWorker from "./tab-answer?worker&inline";
import type { TabName } from "./tab-lock";

/** In `localStorage`: the tab that left last, so the next one does not wait for it. */
const GONE = "banki-tab-gone";

/** Storage can be blocked. Then the next tab only waits a moment longer. */
const stored = <T>(work: () => T) => {
  try {
    return work();
  } catch {
    return null;
  }
};

/** null where the browser has web locks: they do the job there. */
export function pageTab() {
  if (navigator.locks || typeof BroadcastChannel === "undefined") return null;
  const id = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join("");
  const answer = new AnswerWorker({ name: id });
  const gone = stored(() => localStorage.getItem(GONE));
  return {
    /** The store worker's name: who the tab is, and which tab said goodbye. */
    name: JSON.stringify({ id, gone } satisfies TabName),
    /** This tab does not have the decks: no more answers. */
    stop: () => answer.terminate(),
    /** Call once this tab has the decks. `check` runs each time the page wakes. Returns how to stop. */
    watch(check: () => void) {
      const leave = () => stored(() => localStorage.setItem(GONE, id));
      // Back, also from the back/forward cache: this tab is not gone after all.
      const wake = () => {
        stored(() => localStorage.getItem(GONE) === id && localStorage.removeItem(GONE));
        check();
      };
      // Only when it shows: a page that unloads says `visibilitychange` after `pagehide`.
      const show = () => document.visibilityState === "visible" && wake();
      window.addEventListener("pagehide", leave);
      window.addEventListener("pageshow", wake);
      document.addEventListener("visibilitychange", show);
      document.addEventListener("resume", check);
      return () => {
        window.removeEventListener("pagehide", leave);
        window.removeEventListener("pageshow", wake);
        document.removeEventListener("visibilitychange", show);
        document.removeEventListener("resume", check);
        answer.terminate();
      };
    },
  };
}
