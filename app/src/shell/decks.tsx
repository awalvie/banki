import { useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import type { Deck } from "../engine";
import { useEngine } from "./engine-context";
import { NameDialog } from "./dialogs";
import { IconPencil } from "./nav";
import { go } from "./router";
import { BandHead, useKeys, useNarrow } from "./ui";

export function Decks() {
  const { decks, status, createDeck } = useEngine();
  const narrow = useNarrow();
  const [dialog, setDialog] = useState(false);
  const empty = status === "ready" && decks.length === 0;
  const dueToday = decks.reduce((n, d) => n + d.due, 0);

  const study = (id: number) => go(`/review/${id}`);
  const move = (dir: number) => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-deck] .btn-primary")];
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[Math.min(els.length - 1, Math.max(0, i + dir))]?.focus();
  };
  useKeys({
    ArrowDown: (e) => { e.preventDefault(); move(1); },
    ArrowUp: (e) => { e.preventDefault(); move(-1); },
    n: () => setDialog(true),
    i: () => go("/import"),
  });

  return (
    <>
      <BandHead cover="sun">
        <h1 className="bk-h1">Decks</h1>
        {!empty && dueToday > 0 && <p className="bk-sub">{dueToday} cards due today</p>}
        {!empty && dueToday === 0 && <p className="bk-sub">Nothing due today.</p>}
      </BandHead>
      <main className="bk-page bk-wide">
        {status === "error" ? (
          <section className="bk-empty">
            <h2 className="bk-h2">Banki couldn’t open your decks.</h2>
          </section>
        ) : status === "loading" ? null : empty ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No decks yet.</h2>
            <p className="bk-sub">Bring your Anki decks over, progress and all.</p>
            <div className="bk-actions is-center">
              <Button onPress={() => go("/import")}>Import from Anki</Button>
              <Button variant="secondary" onPress={() => setDialog(true)}>Start a new deck</Button>
            </div>
          </section>
        ) : (
          <>
            <ul className="bk-rows">
              {decks.map((d) => (
                <Row key={d.id} d={d} narrow={narrow} onStudy={() => study(d.id)} />
              ))}
            </ul>
            <RACButton className="bk-new-row" onPress={() => setDialog(true)}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" /></svg>
              New deck
            </RACButton>
          </>
        )}

        {dialog && (
          <NameDialog title="New deck" cta="Create" onClose={() => setDialog(false)} onSave={async (name) => {
            await createDeck(name);
            setDialog(false);
          }} />
        )}
      </main>
    </>
  );
}

function Row({ d, narrow, onStudy }: { d: Deck; narrow: boolean; onStudy: () => void }) {
  return (
    <li className="bk-row" data-deck={d.id} onClick={narrow ? onStudy : undefined}>
      <div className="bk-row-body">
        <span className="bk-emoji" aria-hidden="true">{d.emoji}</span>
        <div className="bk-row-text">
          <a className="bk-row-name" href={`#/deck/${d.id}`} onClick={(e) => e.stopPropagation()}>{d.name}</a>
          <span className="bk-row-counts">
            {d.due > 0 ? <b className="bk-due">{d.due} due</b> : <span className="bk-nodue">Nothing due</span>}
            {d.new > 0 && <span className="bk-new">{d.new} new</span>}
          </span>
        </div>
      </div>
      <div className="bk-row-actions" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" onPress={onStudy}>Study</Button>
        <RACButton className="bk-icon" aria-label={`Edit ${d.name}`} onPress={() => go(`/deck/${d.id}`)}><IconPencil /></RACButton>
      </div>
    </li>
  );
}
