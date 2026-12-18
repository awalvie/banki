import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../../components/Button";
import { NameDialog } from "./dialogs";
import { IconPencil } from "./nav";
import { go } from "./router";
import { useStore, type Deck } from "./store";
import { BandHead, Cover, useKeys, useNarrow } from "./ui";

type Dlg = "new" | null;

export function Decks({ sub }: { sub?: string }) {
  const st = useStore();
  const narrow = useNarrow();
  const [dlg, setDlg] = useState<Dlg>(sub === "new" ? "new" : null);
  const empty = st.decks.length === 0;

  useEffect(() => { st.setOrigin("/decks"); }, []);

  const study = (id: string) => { st.setOrigin("/decks"); st.startSession(id); go(`/review/${id}`); };
  const focused = () => (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-deck]");
  const move = (dir: number) => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-deck] .btn-primary")];
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[Math.min(els.length - 1, Math.max(0, i + dir))]?.focus();
  };
  useKeys({
    ArrowDown: (e) => { e.preventDefault(); move(1); },
    ArrowUp: (e) => { e.preventDefault(); move(-1); },
    ArrowRight: () => { const id = focused()?.dataset.deck; if (id) go(`/deck/${id}`); },
    n: () => (st.decks[0] ? go(`/deck/${st.decks[0].id}/add`) : setDlg("new")),
    i: () => go("/import"),
  });

  return (
    <>
      <BandHead cover="sun">
        <h1 className="fl-h1">Decks</h1>
        {!empty && st.dueToday > 0 && <p className="fl-sub">{st.dueToday} cards due today</p>}
        {!empty && st.dueToday === 0 && <p className="fl-sub">Nothing due today.</p>}
      </BandHead>
      <main className="fl-page fl-wide">
      {empty ? (
        <section className="fl-empty">
          <h2 className="fl-h2">No decks yet.</h2>
          <p className="fl-sub">Bring your Anki decks over, progress and all.</p>
          <div className="fl-actions is-center">
            <Button onPress={() => go("/import")}>Import from Anki</Button>
            <Button variant="secondary" onPress={() => setDlg("new")}>Start a new deck</Button>
          </div>
        </section>
      ) : (
        <>
          <ul className="fl-rows">
            {st.decks.map((d) => (
              <Row key={d.id} d={d} narrow={narrow} onStudy={() => study(d.id)} />
            ))}
          </ul>
          <RACButton className="fl-new-row" onPress={() => setDlg("new")}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" /></svg>
            New deck
          </RACButton>
        </>
      )}

      {dlg === "new" && (
        <NameDialog title="New deck" cta="Next" onClose={() => setDlg(null)} onSave={(name) => {
          const d = st.addDeck(name);
          setDlg(null);
          go(`/deck/${d.id}/add`);
        }} />
      )}
      </main>
    </>
  );
}


function Row({ d, narrow, onStudy }: { d: Deck; narrow: boolean; onStudy: () => void }) {
  return (
    <li className="fl-row" data-deck={d.id} onClick={narrow ? onStudy : undefined}>
      <div className="fl-row-body">
        <span className="fl-emoji" aria-hidden="true">{d.emoji}</span>
        <div className="fl-row-text">
          <a className="fl-row-name" href={`#/deck/${d.id}`} onClick={(e) => e.stopPropagation()}>{d.name}</a>
          <span className="fl-row-counts">
            {d.due > 0 ? <b className="fl-due">{d.due} due</b> : <span className="fl-nodue">Nothing due</span>}
            {d.fresh > 0 && <span className="fl-new">{d.fresh} new</span>}
          </span>
        </div>
      </div>
      <div className="fl-row-actions" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" onPress={onStudy}>Study</Button>
        <RACButton className="fl-icon" aria-label={`Edit ${d.name}`} onPress={() => go(`/deck/${d.id}`)}><IconPencil /></RACButton>
      </div>
    </li>
  );
}
