import { useEffect, useState } from "react";
import { Button as RACButton, ToggleButton } from "react-aria-components";
import { toast } from "sonner";
import { RateButtons } from "../components/RateButtons";
import { Stage } from "../components/Stage";
import { answerToType, canShow, compareAnswer, showsAnswer, type Rating } from "../engine";
import { CardContent } from "./CardContent";
import { CardSides } from "./card-sides";
import { previewText, soundNames } from "./card-html";
import { CardEditor } from "./editor";
import { useEngine } from "./engine-context";
import { formatCount, rowFront, undoneText } from "./format";
import { IconClose, IconKeys, IconPencil, IconStar, IconUndo } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { useReadAloud } from "./read-aloud";
import { leave, replace } from "./route";
import { setSpeed, soundState, speedAfter, stopSound } from "./sound";
import { stopSpeech } from "./speech";
import { CARD_GONE, FAILED } from "./review-text";
import { useStar } from "./star";
import { useStudy } from "./study";
import { Compared, TypeAnswer } from "./type-answer";
import { comparisonWords } from "./type-words";
import { useCardFit } from "./use-card-fit";
import { useWrite } from "./use-write";
import "./review.css";

export const REVIEW_KEYS = defineKeys("Review", [
  [" ", ["Space", "Show answer, or Skip"]],
  ["1", ["1–4", "Rate"]],
  ["2", null],
  ["3", null],
  ["4", null],
  ["k", ["K", "I know this already"]],
  ["z", ["Z", "Undo"]],
  ["e", ["E", "Edit card"]],
  ["f", ["F", "Star card"]],
  ["r", ["R", "Play again"]],
  ["x", ["X", "Sound speed"]],
  ["s", ["S", "Read aloud"]],
  ["Ctrl+z", ["Ctrl+Z", "Undo, while typing"]],
  ["Escape", ["Esc", "Leave"]],
]);

const ReviewContent = (props: { html: string; className?: string }) => <CardContent {...props} inReview />;

export function Review({ id, onShortcuts }: { id: number; onShortcuts: () => void }) {
  const { run, flat, status, changes } = useEngine();
  const study = useStudy();
  const write = useWrite();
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

  // The card may have changed since the run read it: Ctrl+K opens a card's editor, and Back comes here again. A
  // sync can also delete or edit it (`changes`). A card that is gone, also with its deck, drops out of the run.
  const [, setRead] = useState(0);
  useEffect(() => {
    if (!runIsHere) return;
    const was = run.current()?.id;
    void run.refresh().then(() => {
      // The next card starts on its question.
      if (run.current()?.id !== was) setAnswerShown(false);
      setRead((n) => n + 1);
    }, (e) => console.error(e));
  }, [changes]);

  // A sound and a voice end with their card: on the next card, after a rating, and on leaving Review.
  const answered = run?.summary().answers;
  const shownCard = `${answered}-${card?.id}`;
  useEffect(() => () => (stopSound(), stopSpeech()), [shownCard]);

  // The options are those of the card's own deck, which can be a sub-deck of the one in review.
  const options = flat.find((d) => d.id === card?.deckId)?.study;
  const aloud = useReadAloud({ card: editing ? null : card, study: options, answerShown, shown: `${shownCard}-${answerShown}` });
  const toType = card && options ? answerToType(card, options.typeAnswer) : null;
  // What you type is not stored, and it goes with its card.
  const [typing, setTyping] = useState({ card: "", text: "" });
  const typed = typing.card === shownCard ? typing.text : "";
  const result = answerShown && toType ? compareAnswer(toType.answer, typed, toType) : null;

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
    if ((await write(() => run.rate(rating).then(() => true), FAILED.rate)) === true) next();
  };

  /** The card needs no study: it leaves the run. As with a rating, the answer shows first. */
  const know = async () => {
    if (!run || !playable) return;
    if (!answerShown) return show();
    if ((await write(() => run.know().then(() => true), FAILED.know)) === true) next();
  };

  const skip = async () => {
    if (!run) return;
    if ((await write(() => run.skip().then(() => true), FAILED.skip)) === true) next();
  };

  const undo = async () => {
    if (!run?.canUndo()) return;
    const undone = await write(() => run.undo(), FAILED.undo);
    if (!undone) return;
    if (!undone.card) return toast(CARD_GONE);
    // A card paused since its rating does not come back: the card on screen keeps its question side.
    setAnswerShown(run.current()?.id === undone.card.id);
    toast(undoneText(undone.rating, rowFront(undone.card, previewText(undone.card.front))));
  };

  /** Space shows the answer. On a card banki cannot show, it is Skip. A focused button keeps its own Space. */
  const space = (e: KeyboardEvent) => {
    if (playable) return show();
    if (!e.repeat && !(e.target as Element).closest("button, a")) void skip();
  };

  const edit = () => {
    if (!playable) return;
    stopSpeech();
    stopSound();
    setEditing(true);
  };

  // Read the card again, so the star shows what is stored.
  const setStar = useStar(async () => {
    await run?.refresh();
    setRead((n) => n + 1);
  });
  const star = () => {
    if (card) void setStar([card.id], !card.starred);
  };

  /** Back from the editor: read the card again. It is the same card on the same side, unless it was deleted. */
  const closeEditor = async () => {
    setEditing(false);
    if (!run || !card) return;
    await write(() => run.refresh(), FAILED.read);
    if (run.current()?.id !== card.id) next();
  };

  /** X: the next speed, on a card whose sides on screen have sound. */
  const changeSpeed = () => {
    if (card && soundNames(card.front + (answerShown ? card.back : "")).length > 0) setSpeed(speedAfter(soundState().speed));
  };

  useKeys(REVIEW_KEYS, {
    " ": space,
    "1": () => void rate("again"),
    "2": () => void rate("hard"),
    "3": () => void rate("good"),
    "4": () => void rate("easy"),
    k: () => void know(),
    z: () => void undo(),
    e: edit,
    f: star,
    r: aloud.replay,
    x: changeSpeed,
    s: aloud.readAloud,
    // In a field with text, Ctrl+Z stays the field's own.
    "Ctrl+z": (e) => {
      if (typed) return;
      e.preventDefault();
      void undo();
    },
    Escape: exit,
  });

  const face = useCardFit(card ? `${run?.summary().answers}-${card.id}` : "", answerShown && card?.kind !== "cloze" && card?.kind !== "occlusion");

  if (!deck || !run || !card) return null;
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
            <RACButton className="bk-icon bk-undo" aria-label="Undo" onPress={() => void undo()}><IconUndo /></RACButton>
          )}
          {/* Review has no sidebar, so the way to the keys is here. Only where there is a keyboard. */}
          <RACButton className="bk-icon bk-to-keys" aria-label="Keyboard shortcuts" onPress={onShortcuts}><IconKeys /></RACButton>
          <RACButton className="bk-icon bk-edit" aria-label="Edit card" isDisabled={!playable} onPress={edit}><IconPencil /></RACButton>
          <RACButton className="bk-icon" aria-label="Exit" onPress={exit}><IconClose /></RACButton>
        </div>
      </header>

      {/* The key makes each card come in anew. A press on the strip beside the star shows the answer too. */}
      <div className="bk-card" key={`${answers}-${card.id}`} onClick={(e) => { if (e.target === e.currentTarget) show(); }}>
        <div className="bk-face" ref={face} onClick={show} data-uicheck-user>
          <CardSides card={card} answerShown={answerShown} playable={playable} Content={ReviewContent} tools={aloud.tools} />
        </div>
        {/* On the card, as Anki's flag: it belongs to the card, and the header is full. */}
        <ToggleButton className="bk-icon bk-star" aria-label="Star" isSelected={card.starred} onChange={star}><IconStar filled={card.starred} /></ToggleButton>
      </div>

      <div className="bk-foot">
        {!playable ? (
          <RACButton className="bk-show is-skip" onPress={() => void skip()}>Skip<kbd className="bk-keyhint" aria-hidden="true">Space</kbd></RACButton>
        ) : answerShown && intervals ? (
          <div className="bk-rates">
            {result && <Compared result={result} answer={showsAnswer(card!, toType!.answer) ? undefined : toType!.answer} />}
            <RateButtons intervals={intervals} onRate={(r) => void rate(r)} />
          </div>
        ) : toType ? (
          <TypeAnswer key={shownCard} value={typed} onChange={(text) => setTyping({ card: shownCard, text })} onShow={show} lang={(card.mirrored ? options?.speakFront : options?.speakBack)?.replaceAll("_", "-")} />
        ) : (
          <RACButton className="bk-show" onPress={show}>Show answer<kbd className="bk-keyhint" aria-hidden="true">Space</kbd></RACButton>
        )}
        {/* After the answer (ADR 0019). Its room is there before, so the card and the buttons do not move. */}
        {playable && (answerShown
          ? <RACButton className="bk-know" onPress={() => void know()}>I know this already<kbd className="bk-keyhint" aria-hidden="true">K</kbd></RACButton>
          : <span className="bk-know is-held" aria-hidden="true" />)}
      </div>

      {/* There all the time: a screen reader says what changes in it. */}
      <p className="bk-sr bk-said" role="status">{result ? comparisonWords(result, typed, toType!.answer) : ""}</p>

      {editing && <CardEditor deckId={card.deckId} card={card} onClose={() => void closeEditor()} />}
    </Stage>
  );
}
