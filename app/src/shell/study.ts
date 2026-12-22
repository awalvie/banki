import { useCallback } from "react";
import { noteStudied } from "./deck-focus";
import { useEngine, type RunKind } from "./engine-context";
import { go, replace } from "./route";

/**
 * Start a run of a deck (or what `kind` asks for) and open it: Review when there is a card to show, Done when not.
 * `swap` takes the place of the screen in history, for a move inside the review flow.
 */
export function useStudy() {
  const { startRun } = useEngine();
  return useCallback(async (deckId: number, { swap = false, ...kind }: RunKind & { swap?: boolean } = {}) => {
    const run = await startRun(deckId, kind);
    if (!run) return;
    noteStudied(deckId);
    (swap ? replace : go)(run.current() ? { name: "review", id: deckId } : { name: "done" });
  }, [startRun]);
}
