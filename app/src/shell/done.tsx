import { useEffect, useRef, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { useEngine } from "./engine-context";
import { doneLine, undoneText } from "./format";
import { useKeys } from "./keys";
import { replace } from "./route";
import "./review.css";

/** How many new cards Study more adds. */
const MORE = 10;

export function Done() {
  const { run, decks, status, change, study } = useEngine();
  const deck = run ? decks.find((d) => d.id === run.deckId) : undefined;
  const [set, setSet] = useState(false);
  const busy = useRef(false);

  // The sun sets a moment after the screen shows.
  useEffect(() => {
    const timer = setTimeout(() => setSet(true), 60);
    return () => clearTimeout(timer);
  }, []);

  // A reload has no run to show.
  useEffect(() => {
    if (status === "ready" && !deck) replace({ name: "decks" });
  }, [status, deck]);

  const toDecks = () => replace({ name: "decks" });

  /** Take back the last rating and go to that card. */
  const undo = async () => {
    if (!run?.canUndo() || busy.current) return;
    busy.current = true;
    try {
      const undone = await change(() => run.undo());
      if (!undone) return;
      toast(undoneText(undone.rating, undone.card.front));
      replace({ name: "review", id: run.deckId });
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't take that back.");
    } finally {
      busy.current = false;
    }
  };

  useKeys({
    Escape: toDecks,
    // A focused button handles its own Enter.
    Enter: (e) => { if (!(e.target instanceof HTMLButtonElement)) toDecks(); },
    z: () => void undo(),
  });

  if (!run || !deck) return null;
  const { cards, ms } = run.summary();
  const other = decks.find((d) => d.id !== deck.id && d.due > 0);

  return (
    <Stage cover={deck.cover} t={1} set={set} className="bk-done">
      <div className="bk-done-body">
        <h1 className="bk-h1">Done for today.</h1>
        {cards > 0 && <p className="bk-sub">{doneLine(cards, ms)}</p>}
        {other && (
          <RACButton className="bk-nudge" onPress={() => void study(other.id, { replace: true })}>
            {other.name} has {other.due} due →
          </RACButton>
        )}
      </div>
      <div className="bk-actions is-center">
        <Button onPress={toDecks}>Back to decks</Button>
        {deck.newAvailable > 0 && <Button variant="secondary" onPress={() => void study(deck.id, { more: MORE, replace: true })}>Study {MORE} more</Button>}
      </div>
    </Stage>
  );
}
