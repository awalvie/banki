import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import { RateButtons } from "../components/RateButtons";
import { Stage } from "../components/Stage";
import { canShow, type Rating } from "../engine";
import { CardContent } from "./CardContent";
import { cardSize } from "./card-size";
import { previewText, soundNames } from "./card-html";
import { CardEditor } from "./editor";
import { useEngine } from "./engine-context";
import { formatCount, undoneText } from "./format";
import { IconClose, IconPencil, IconUndo } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { leave, replace } from "./route";
import { stopSound, useSound } from "./sound";
import { useStudy } from "./study";
import { useCardFit } from "./use-card-fit";
import { useWrite } from "./use-write";
import "./review.css";

export const REVIEW_KEYS = defineKeys("Review", [
  [" ", ["Space", "Show answer, or Skip"]],
  ["1", ["1–4", "Rate"]],
  ["2", null],
  ["3", null],
  ["4", null],
  ["z", ["Z", "Undo"]],
  ["e", ["E", "Edit card"]],
  ["r", ["R", "Replay sound"]],
  ["Escape", ["Esc", "Leave"]],
]);

/** A wavy rule that draws itself between the question and the answer. */
function Rule() {
  return (
    <svg className="bk-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" pathLength={80} />
    </svg>
  );
}

export function Review({ id }: { id: number }) {
  const { run, flat, status } = useEngine();
  const study = useStudy();
  const write = useWrite();
  const play = useSound();
  const deck = flat.find((d) => d.id === id);
  const runIsHere = run !== null && run.deckId === id;
  const card = runIsHere ? run.current() : null;
  const [answerShown, setAnswerShown] = useState(false);
  const [editing, setEditing] = useState(false);

  // A reload or a link has no run yet. A run with no card left is Done.
  useEffect(() => {
    if (status !== "ready") return;
    if (!deck) replace({ name: "decks" });
    else if (!runIsHere) void study(id, { swap: true });
    else if (!card) replace({ name: "done" });
  }, [status, deck, runIsHere, card, id, study]);

  // The card may have changed since the run read it: Ctrl+K opens a card's editor, and Back comes here again.
  const [, setRead] = useState(0);
  useEffect(() => {
    if (runIsHere) void run.refresh().then(() => setRead((n) => n + 1), (e) => console.error(e));
  }, []);

  // A sound ends with its card: on the next card, after a rating, and on leaving Review.
  const answered = run?.summary().answers;
  useEffect(() => stopSound, [answered, card?.id]);

  /** After a write: on to the next card, or to Done. */
  const next = () => {
    setAnswerShown(false);
    if (!run?.current()) replace({ name: "done" });
  };

  // A card banki cannot show has no answer to show and no rating: only Skip works.
  const playable = card !== null && canShow(card);
  const show = () => {
    if (playable) setAnswerShown(true);
  };
  const exit = () => leave({ name: "decks" });

  const rate = async (rating: Rating) => {
    if (!run || !playable) return;
    // Before the answer is shown the number keys only show it: no blind rating.
    if (!answerShown) return show();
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
    if (!undone.card) return toast("That card is gone, so nothing was brought back.");
    // A card paused since its rating does not come back: the card on screen keeps its question side.
    setAnswerShown(run.current()?.id === undone.card.id);
    toast(undoneText(undone.rating, previewText(undone.card.front)));
  };

  /** Space shows the answer. On a card banki cannot show, it is Skip. A focused button keeps its own Space. */
  const space = (e: KeyboardEvent) => {
    if (playable) return show();
    if (!e.repeat && !(e.target as Element).closest("button, a")) void skip();
  };

  const edit = () => {
    if (playable) setEditing(true);
  };

  /** Back from the editor: read the card again. It is the same card on the same side, unless it was deleted. */
  const closeEditor = async () => {
    setEditing(false);
    if (!run || !card) return;
    await write(() => run.refresh(), "banki couldn't read the card.");
    if (run.current()?.id !== card.id) next();
  };

  /** R: the sound of the answer when it is shown and has one, else the sound of the question. */
  const replay = () => {
    if (!card) return;
    const back = answerShown ? soundNames(card.back) : [];
    const [name] = back.length > 0 ? back : soundNames(card.front);
    if (name) void play(name);
  };

  useKeys(REVIEW_KEYS, {
    " ": space,
    "1": () => void rate("again"),
    "2": () => void rate("hard"),
    "3": () => void rate("good"),
    "4": () => void rate("easy"),
    z: () => void undo(),
    e: edit,
    r: replay,
    Escape: exit,
  });

  const face = useCardFit(card ? `${run?.summary().answers}-${card.id}` : "", answerShown && card?.kind !== "cloze");

  if (!deck || !run || !card) return null;
  const size = `bk-size-${cardSize(card.front)}`;
  const left = run.cardsLeft();
  const { answers } = run.summary();
  const intervals = run.intervals();

  return (
    <Stage cover={deck.cover} progress={answers + left === 0 ? 0 : answers / (answers + left)} scene="free" className="bk-review">
      <header className="bk-top">
        <span className="bk-emoji" aria-hidden="true">{deck.emoji}</span>
        <div className="bk-top-text">
          <h1 className="bk-title" title={deck.name}>{deck.name}</h1>
          <span className="bk-left">{formatCount(left)} left</span>
        </div>
        <div className="bk-top-tools">
          {run.canUndo() && (
            <RACButton className="bk-undo" aria-label="Undo" onPress={() => void undo()}><IconUndo /><span className="bk-undo-label">Undo</span></RACButton>
          )}
          <RACButton className="bk-icon bk-edit" aria-label="Edit card" isDisabled={!playable} onPress={edit}><IconPencil /></RACButton>
          <RACButton className="bk-icon" aria-label="Exit" onPress={exit}><IconClose /></RACButton>
        </div>
      </header>

      <div className="bk-face" ref={face} key={`${answers}-${card.id}`} onClick={show} data-uicheck-user>
        {card.kind === "cloze" ? (
          // One sentence: the blank turns into the answer.
          <>
            <div className="bk-stack">
              <CardContent className={`bk-word bk-cloze ${size}`} html={answerShown ? card.back : card.front} />
              {/* The other side, unseen: it holds its height. */}
              <div className="bk-reserve" aria-hidden="true"><CardContent className={`bk-word bk-cloze ${size}`} html={answerShown ? card.front : card.back} /></div>
            </div>
            {answerShown ? <Rule /> : <div className="bk-reserve" aria-hidden="true"><Rule /></div>}
          </>
        ) : (
          <CardContent className={`bk-word ${size}${playable ? "" : " bk-nope"}`} html={card.front} />
        )}
        {!playable && <p className="bk-note">banki can't show this card type yet.</p>}
        {playable && card.kind !== "cloze" && (
          // Before the flip this holds the answer's room, so the front does not move when the answer comes.
          <div className={answerShown ? "bk-shown" : "bk-reserve"} aria-hidden={!answerShown}>
            <Rule />
            <CardContent className="bk-answer" html={card.back} />
          </div>
        )}
      </div>

      {!playable ? (
        <RACButton className="bk-show is-skip" onPress={() => void skip()}>Skip<kbd className="bk-keyhint" aria-hidden="true">Space</kbd></RACButton>
      ) : answerShown && intervals ? (
        <RateButtons intervals={intervals} onRate={(r) => void rate(r)} />
      ) : (
        <RACButton className="bk-show" onPress={show}>Show answer<kbd className="bk-keyhint" aria-hidden="true">Space</kbd></RACButton>
      )}

      {editing && <CardEditor deckId={card.deckId} card={card} onClose={() => void closeEditor()} />}
    </Stage>
  );
}
