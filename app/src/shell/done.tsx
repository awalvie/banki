import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { previewText } from "./card-html";
import { useEngine } from "./engine-context";
import { nextDueLine, undoneText } from "./format";
import { defineKeys, useKeys } from "./keys";
import { replace } from "./route";
import { CARD_GONE, DONE_AFTER, doneView, FAILED, STUDY_MORE } from "./review-text";
import { useStudy } from "./study";
import { useWrite } from "./use-write";
import "./review.css";

export const DONE_KEYS = defineKeys("Done for today", [
  ["Enter", ["Enter", "Back"]],
  ["z", ["Z", "Undo"]],
  ["Escape", ["Esc", "Back"]],
]);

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
  // "Study these" started on the deck page, which is the entry before this one.
  const back = () => (run?.picked ? history.back() : toDecks());

  /** Take back the last rating and go to that card. */
  const undo = async () => {
    if (!run?.canUndo()) return;
    const undone = await write(() => run.undo(), FAILED.undo);
    if (!undone) return;
    if (!undone.card) return void toast(CARD_GONE);
    toast(undoneText(undone.rating, previewText(undone.card.front)));
    replace({ name: "review", id: run.deckId });
  };

  useKeys(DONE_KEYS, {
    Escape: back,
    // A focused button handles its own Enter.
    Enter: (e) => { if (!(e.target instanceof HTMLButtonElement)) back(); },
    z: () => void undo(),
  });

  if (!run || !deck) return null;
  const { nothing, name, title, line, other, otherName, more } = doneView(flat, deck, run.summary(), nextDue, run.picked);
  // Three buttons at most: Back to decks, and the two that are for other cards.
  const early = !nothing && !run.picked && ahead > 0 && !(other && more);

  return (
    <Stage cover={deck.cover} progress={1} sunDown={sunDown} className="bk-done">
      <div className="bk-done-main">
        <div className="bk-done-body">
          <h1 className="bk-h1">{nothing || run.picked ? title : <><span className="bk-clamp" title={name}>{name}</span> {DONE_AFTER}</>}</h1>
          {line && <p className="bk-sub">{line}</p>}
        </div>
        <div className="bk-actions is-center">
          {run.picked ? (
            <>
              <Button onPress={back}>Back to deck</Button>
              <Button variant="secondary" onPress={toDecks}>Back to decks</Button>
            </>
          ) : other ? (
            <>
              <Button onPress={() => void study(other.id, { swap: true })}>
                <span className="bk-btn-label"><span>Study </span><span className="bk-btn-name">{otherName}</span><span> next</span></span>
              </Button>
              <Button variant="secondary" onPress={toDecks}>Back to decks</Button>
            </>
          ) : (
            <Button onPress={toDecks}>Back to decks</Button>
          )}
          {more && <Button variant="secondary" onPress={() => void study(deck.id, { more: STUDY_MORE, swap: true })}>Study {STUDY_MORE} more</Button>}
          {early && <Button variant="secondary" onPress={() => void study(deck.id, { ahead: true, swap: true })}>Review tomorrow's {ahead === 1 ? "card" : "cards"}</Button>}
        </div>
      </div>
    </Stage>
  );
}
