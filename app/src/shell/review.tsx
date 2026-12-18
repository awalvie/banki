import { useEffect, useRef, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { RateButtons } from "../components/RateButtons";
import { Stage } from "../components/Stage";
import type { Rating } from "../engine";
import { CardContent } from "./CardContent";
import { CardEditor } from "./editor";
import { useEngine } from "./engine-context";
import { undoneText } from "./format";
import { IconClose, IconPencil, IconUndo } from "./icons";
import { useKeys } from "./keys";
import { leave, replace } from "./route";
import "./review.css";

/** A wavy rule that draws itself between the question and the answer. */
function Rule() {
  return (
    <svg className="bk-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" pathLength={80} />
    </svg>
  );
}

export function Review({ id }: { id: number }) {
  const { run, decks, status, change, study } = useEngine();
  const deck = decks.find((d) => d.id === id);
  const live = run !== null && run.deckId === id;
  const card = live ? run.current() : null;
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState(false);
  // One write at a time: a held key must not rate two cards.
  const busy = useRef(false);

  // A reload or a link has no run yet. A run with no card left is Done.
  useEffect(() => {
    if (status !== "ready") return;
    if (!deck) replace({ name: "decks" });
    else if (!live) void study(id, { replace: true });
    else if (!card) replace({ name: "done" });
  }, [status, deck, live, card, id, study]);

  /** Run one write. Nothing else runs until it ends. A failure shows a toast. */
  const write = async <T,>(work: () => Promise<T>, failed: string): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    try {
      return await change(work);
    } catch (e) {
      console.error(e);
      toast.error(failed);
      return undefined;
    } finally {
      busy.current = false;
    }
  };

  /** After a write: on to the next card, or to Done. */
  const next = () => {
    setShown(false);
    if (!run?.current()) replace({ name: "done" });
  };

  const show = () => setShown(true);
  const exit = () => leave({ name: "decks" });

  const rate = async (rating: Rating) => {
    if (!run || !card) return;
    // Before the answer is shown the number keys only show it: no blind rating.
    if (!shown) return show();
    if ((await write(() => run.rate(rating).then(() => true), "banki couldn't save that rating.")) === true) next();
  };

  const skip = async () => {
    if (!run) return;
    if ((await write(() => run.skip().then(() => true), "banki couldn't skip that card.")) === true) next();
  };

  const undo = async () => {
    if (!run?.canUndo()) return;
    const undone = await write(() => run.undo(), "banki couldn't take that back.");
    if (!undone) return;
    setShown(true);
    toast(undoneText(undone.rating, undone.card.front));
  };

  const edit = () => {
    if (card?.editable) setEditing(true);
  };

  /** Back from the editor: read the card again. It is the same card on the same side, unless it was deleted. */
  const closeEditor = async () => {
    setEditing(false);
    if (!run || !card) return;
    await write(() => run.refresh(), "banki couldn't read the card.");
    if (run.current()?.id !== card.id) next();
  };

  useKeys({
    " ": (e) => { e.preventDefault(); show(); },
    "1": () => void rate("again"),
    "2": () => void rate("hard"),
    "3": () => void rate("good"),
    "4": () => void rate("easy"),
    z: () => void undo(),
    e: edit,
    Escape: exit,
  });

  if (!deck || !run || !card) return null;
  const left = run.cardsLeft();
  const rated = run.summary().cards;
  const intervals = run.intervals();

  return (
    <Stage cover={deck.cover} t={rated + left === 0 ? 0 : rated / (rated + left)} className="bk-review">
      <header className="bk-top">
        <span className="bk-emoji" aria-hidden="true">{deck.emoji}</span>
        <div className="bk-top-text">
          <h2 className="bk-title">{deck.name}</h2>
          <span className="bk-left">{left} left</span>
        </div>
        <div className="bk-top-tools">
          {run.canUndo() && (
            <RACButton className="bk-undo" onPress={() => void undo()}><IconUndo />Undo</RACButton>
          )}
          <RACButton className="bk-icon bk-edit" aria-label="Edit card" isDisabled={!card.editable} onPress={edit}><IconPencil /></RACButton>
          <RACButton className="bk-icon" aria-label="Exit" onPress={exit}><IconClose /></RACButton>
        </div>
      </header>

      <div className="bk-face" key={`${rated}-${card.id}`} onClick={card.editable ? show : undefined}>
        <CardContent className={`bk-word${card.editable ? "" : " bk-nope"}`} html={card.front} />
        {!card.editable && <p className="bk-note">banki can't show this card type yet.</p>}
        {shown && card.editable && (
          <>
            <Rule />
            <CardContent className="bk-answer" html={card.back} />
          </>
        )}
      </div>

      {!card.editable ? (
        <Button variant="secondary" onPress={() => void skip()}>Skip</Button>
      ) : shown && intervals ? (
        <RateButtons intervals={intervals} onRate={(r) => void rate(r)} />
      ) : (
        <RACButton className="bk-show" onPress={show}>Show answer<kbd className="bk-keyhint" aria-hidden="true">Space</kbd></RACButton>
      )}

      {editing && <CardEditor deckId={card.deckId} card={card} onClose={() => void closeEditor()} />}
    </Stage>
  );
}
