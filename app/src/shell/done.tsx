import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { relatives } from "../engine";
import { previewText } from "./card-html";
import { useEngine } from "./engine-context";
import { deckLabel, doneLine, nextDueLine, undoneText } from "./format";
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
  const { run, flat, status, engine, refreshDecks } = useEngine();
  const study = useStudy();
  const write = useWrite();
  const deck = run ? flat.find((d) => d.id === run.deckId) : undefined;
  const [sunDown, setSunDown] = useState(false);
  const [nextDue, setNextDue] = useState<string | null>(null);
  const [ahead, setAhead] = useState(0);
  const deckId = deck?.id;

  // The deck counts are from before the run.
  useEffect(() => { void refreshDecks(); }, [refreshDecks]);

  // Reviews of tomorrow that can be done now.
  useEffect(() => {
    if (!engine || deckId === undefined) return;
    let live = true;
    engine.countAhead(deckId).then((n) => live && setAhead(n), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, deckId]);

  // When the next card comes, if one will.
  useEffect(() => {
    if (!engine || deckId === undefined) return;
    let live = true;
    engine.nextDue(deckId).then((due) => live && setNextDue(due === null ? null : nextDueLine(due, Date.now())), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, deckId]);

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
  // Also a deck whose cards banki cannot show: none of them is in a run.
  const nothing = skippedOnly || (cards === 0 && deck.cards > 0 && deck.cannotShow === deck.cards);
  // Not the deck, its parents or its sub-decks: their due counts hold the deck's own.
  const related = relatives(flat, deck.id);
  const other = flat.find((d) => d.id !== deck.id && !related.has(d.id) && (d.due > 0 || d.new > 0));
  const moreNew = !nothing && deck.newAvailable > 0;
  // Three buttons at most: Back to decks, and the two that are for other cards.
  const early = !nothing && ahead > 0 && !(other && moreNew);

  return (
    <Stage cover={deck.cover} progress={1} sunDown={sunDown} className="bk-done">
      <div className="bk-done-main">
        <div className="bk-done-body">
          <h1 className="bk-h1">{nothing ? "Nothing to review here." : <><span className="bk-clamp" title={deckLabel(flat, deck)}>{deckLabel(flat, deck)}</span> is done for today.</>}</h1>
          {(cards > 0 || (!nothing && nextDue)) && <p className="bk-sub">{[cards > 0 && doneLine(cards, ms), !nothing && nextDue].filter(Boolean).join(" ")}</p>}
        </div>
        <div className="bk-actions is-center">
          {other ? (
            <>
              <Button onPress={() => void study(other.id, { swap: true })}>
                <span className="bk-btn-label"><span>Study </span><span className="bk-btn-name">{deckLabel(flat, other)}</span><span> next</span></span>
              </Button>
              <Button variant="secondary" onPress={toDecks}>Back to decks</Button>
            </>
          ) : (
            <Button onPress={toDecks}>Back to decks</Button>
          )}
          {moreNew && <Button variant="secondary" onPress={() => void study(deck.id, { more: MORE, swap: true })}>Study {MORE} more</Button>}
          {early && <Button variant="secondary" onPress={() => void study(deck.id, { ahead: true, swap: true })}>Review tomorrow's {ahead === 1 ? "card" : "cards"}</Button>}
        </div>
      </div>
    </Stage>
  );
}
