import { useEffect } from "react";
import { dayStart } from "../engine";

/**
 * Calls `refresh` when the deck counts on screen may be old: the page comes back into view, or the study day turns (4 am).
 * A clock check each minute, not one long timer: a timer stops while the computer sleeps.
 */
export function useFreshCounts(refresh: () => Promise<void>) {
  useEffect(() => {
    let day = dayStart(Date.now());
    const read = () => {
      day = dayStart(Date.now());
      void refresh();
    };
    const seen = () => { if (document.visibilityState === "visible") read(); };
    const timer = setInterval(() => { if (dayStart(Date.now()) !== day) read(); }, 60_000);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [refresh]);
}
