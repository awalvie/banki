import { useEffect, useState } from "react";
import { Button } from "react-aria-components";
import { toast } from "sonner";
import { Button as UIButton } from "../../components/Button";
import "../../components/RateButtons.css";
import { CardEditor } from "./editor";
import { go, replace } from "./router";
import { IconPencil, IconUndo } from "./nav";
import { useStore, type Deck } from "./store";
import { Cross, Stage, useKeys } from "./ui";

const RATES = [
  { id: "again", label: "Again", interval: "1m" },
  { id: "hard", label: "Hard", interval: "6m" },
  { id: "good", label: "Good", interval: "10m" },
  { id: "easy", label: "Easy", interval: "4d" },
];

type Q = { kind: "basic"; i: number } | { kind: "cloze" } | { kind: "nope" };

const CLOZE = { before: "Jeg vil ", word: "huske", after: " det." };

function queue(d: Deck, more: boolean): Q[] {
  const basic = d.cards.map((_, i): Q => ({ kind: "basic", i }));
  if (more) return Array.from({ length: 10 }, (_, k) => basic[k % basic.length]);
  if (d.id === "norsk") return [basic[0], basic[1], { kind: "cloze" }, basic[2], basic[3], basic[4]];
  return basic;
}

export function Review({ id, sub }: { id: string; sub?: string }) {
  const st = useStore();
  const deck = st.deck(id);
  const cloze = sub === "cloze" || sub === "cloze-answer" || sub === "cloze-edit";
  const [shown, setShown] = useState(sub === "answer" || sub === "cloze-answer");
  const s = st.session?.deckId === id ? st.session : null;

  useEffect(() => {
    if (deck && !s) st.startSession(id, { done: cloze ? 2 : 0 });
  }, [id, !!s]);
  useEffect(() => () => { toast.dismiss(); }, []);

  if (!deck) return <Gone />;
  const more = s?.more ?? false;
  const q = queue(deck, more);
  const n = s?.n ?? q.length;
  const done = s ? s.done : cloze ? 2 : 0;
  const again = s?.again ?? 0;
  const cur: Q = sub === "cantshow" ? { kind: "nope" } : q[(done + again) % q.length];
  const canUndo = (s?.history.length ?? 0) > 0;
  const [peek, setPeek] = useState(false);
  const editing = peek || sub === "edit" || sub === "cloze-edit";
  const base = `/review/${id}`;

  const exit = () => go(st.origin);
  const show = () => setShown(true);
  const rate = (id?: string) => {
    if (!shown) return show();
    if (sub === "cantshow") return;
    const label = RATES.find((r) => r.id === id)?.label;
    const finished = st.rate(id === "again", { rating: label, card: cur.kind === "basic" ? deck.cards[cur.i].front : cur.kind === "cloze" ? CLOZE.word : undefined });
    setShown(false);
    if (finished) go("/done");
  };
  const undo = () => {
    const u = st.undo();
    if (!u) return;
    setShown(true);
    toast(u.rating && u.card ? `Undid ${u.rating} on ${u.card}` : "Undid last rating");
  };
  const skip = () => (sub === "cantshow" ? go(base) : (st.rate() ? go("/done") : setShown(false)));
  const edit = () => (cur.kind === "nope" ? setPeek(true) : go(`${base}/${cur.kind === "cloze" ? "cloze-edit" : "edit"}`));

  useKeys({
    " ": (e) => { e.preventDefault(); show(); },
    "1": () => rate("again"), "2": () => rate("hard"), "3": () => rate("good"), "4": () => rate("easy"),
    z: undo, e: edit, Escape: exit,
  });

  const front =
    cur.kind === "basic" ? deck.cards[cur.i].front
    : cur.kind === "cloze" ? null
    : "Image occlusion card";
  const back = cur.kind === "basic" ? deck.cards[cur.i].back : "";

  return (
    <Stage cover={deck.cover} t={done / n} className="fl-review">
      <header className="fl-top">
        <span className="fl-emoji" aria-hidden="true">{deck.emoji}</span>
        <div className="fl-top-text">
          <h2 className="fl-title">{deck.name}</h2>
          <span className="fl-left">{n - done} left</span>
        </div>
        <div className="fl-top-tools">
          {canUndo && (
            <Button className="fl-undo" onPress={undo}><IconUndo />Undo</Button>
          )}
          <Button className="fl-x fl-edit" aria-label="Edit card" onPress={edit}><IconPencil /></Button>
          <Button className="fl-x" aria-label="Exit" onPress={exit}><Cross /></Button>
        </div>
      </header>

      <div className={`fl-face${shown ? " is-shown" : ""}`} key={`${done}-${again}`} onClick={show}>
        {cur.kind === "cloze" ? (
          <div className="fl-word fl-cloze">
            {CLOZE.before}
            {shown ? <mark>{CLOZE.word}</mark> : <span className="fl-blank" role="img" aria-label="blank"><svg viewBox="0 0 32 8" width="32" height="8" aria-hidden="true"><circle cx="4" cy="4" r="3.2" fill="currentColor" /><circle cx="16" cy="4" r="3.2" fill="currentColor" /><circle cx="28" cy="4" r="3.2" fill="currentColor" /></svg></span>}
            {CLOZE.after}
          </div>
        ) : (
          <div className={`fl-word${cur.kind === "nope" ? " fl-nope" : ""}`}>{front}</div>
        )}
        {cur.kind === "nope" && <p className="fl-note">Banki can’t show this card type yet.</p>}
        {shown && cur.kind === "basic" && (
          <>
            <Rule />
            <div className="fl-answer">{back}</div>
          </>
        )}
      </div>

      {cur.kind === "nope" ? (
        <UIButton variant="secondary" onPress={skip}>Skip</UIButton>
      ) : shown ? (
        <div className="rate" role="group" aria-label="Rate this card">
          {RATES.map((r, i) => (
            <Button key={r.id} className={`rate-btn${r.id === "good" ? " rate-good" : ""}`} onPress={() => rate(r.id)}>
              <span className="rate-label">{r.label}</span>
              <span className="rate-interval">{r.interval}</span>
              <kbd className="fl-keyhint" aria-hidden="true">{i + 1}</kbd>
            </Button>
          ))}
        </div>
      ) : (
        <Button className="fl-show" onPress={show}>Show answer<kbd className="fl-keyhint" aria-hidden="true">Space</kbd></Button>
      )}

      {editing && (
        <CardEditor
          mode={cur.kind === "basic" ? "edit" : "readonly"}
          deckId={id}
          index={cur.kind === "basic" ? cur.i : undefined}
          text={cur.kind === "nope" ? { front: "Image occlusion card", back: "" } : { front: `${CLOZE.before}[...]${CLOZE.after}`, back: `${CLOZE.before}${CLOZE.word}${CLOZE.after}` }}
          onClose={() => { setPeek(false); if (sub === "edit" || sub === "cloze-edit") replace(base); }}
        />
      )}
    </Stage>
  );
}

function Rule() {
  return (
    <svg className="fl-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Gone() {
  useEffect(() => { replace("/decks"); }, []);
  return null;
}
