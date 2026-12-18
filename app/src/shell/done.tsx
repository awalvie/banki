import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { relatives } from "../engine";
import { previewText } from "./card-html";
import { useEngine } from "./engine-context";
import { deckLabel, doneLine, undoneText } from "./format";
import { defineKeys, useKeys } from "./keys";
import { replace } from "./route";
import { useStudy } from "./study";
import { useWrite } from "./use-write";
import "./review.css";

export const DONE_KEYS = defineKeys("Done for today", [
  ["Enter", ["Enter", "Back to decks"]],
  ["z", ["Z", "Undo"]],
  ["Escape", ["Esc", "Back to decks"]],
]);

/** How many new cards Study more adds. */
const MORE = 10;

export function Done() {
  const { run, flat, status } = useEngine();
  const study = useStudy();
  const write = useWrite();
  const deck = run ? flat.find((d) => d.id === run.deckId) : undefined;
  const [sunDown, setSunDown] = useState(false);

  // The sun sets a moment after the screen shows.
  useEffect(() => {
    const timer = setTimeout(() => setSunDown(true), 60);
    return () => clearTimeout(timer);
  }, []);

  // A reload has no run to show.
  useEffect(() => {
    if (status === "ready" && !deck) replace({ name: "decks" });
  }, [status, deck]);

  const toDecks = () => replace({ name: "decks" });

  /** Take back the last rating and go to that card. */
  const undo = async () => {
    if (!run?.canUndo()) return;
    const undone = await write(() => run.undo(), "banki couldn't take that back.");
    if (!undone) return;
    if (!undone.card) return void toast("That card is gone, so nothing was brought back.");
    toast(undoneText(undone.rating, previewText(undone.card.front)));
    replace({ name: "review", id: run.deckId });
  };

  useKeys(DONE_KEYS, {
    Escape: toDecks,
    // A focused button handles its own Enter.
    Enter: (e) => { if (!(e.target instanceof HTMLButtonElement)) toDecks(); },
    z: () => void undo(),
  });

  if (!run || !deck) return null;
  const { cards, ms, skipped } = run.summary();
  // Only Skips, no rating: nothing was reviewed, so there is nothing to boast about or to add more of.
  const skippedOnly = cards === 0 && skipped > 0;
  // Not the deck, its parents or its sub-decks: their due counts hold the deck's own.
  const related = relatives(flat, deck.id);
  const other = flat.find((d) => d.id !== deck.id && !related.has(d.id) && d.due > 0);

  return (
    <Stage cover={deck.cover} progress={1} sunDown={sunDown} className="bk-done">
      <div className="bk-done-body">
        <h1 className="bk-h1">{skippedOnly ? "Nothing to review here." : "Done for today."}</h1>
        {cards > 0 && <p className="bk-sub">{doneLine(cards, ms)}</p>}
        {other && (
          <RACButton className="bk-nudge" onPress={() => void study(other.id, { swap: true })}>
            {deckLabel(flat, other)} has {other.due} due →
          </RACButton>
        )}
      </div>
      <div className="bk-actions is-center">
        <Button onPress={toDecks}>Back to decks</Button>
        {!skippedOnly && deck.newAvailable > 0 && <Button variant="secondary" onPress={() => void study(deck.id, { more: MORE, swap: true })}>Study {MORE} more</Button>}
      </div>
    </Stage>
  );
}
