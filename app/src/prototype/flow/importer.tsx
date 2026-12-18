import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { go, replace } from "./router";
import { fmt, useStore } from "./store";
import { BandHead, Sheet, Stage, useKeys } from "./ui";

const HELP = "File → Export → Anki Deck Package, with scheduling ticked.";
const TOTAL = 1240;

export function Import({ sub }: { sub?: string }) {
  useKeys({ Escape: () => go("/decks") });
  if (sub === "working") return <Working at={820} />;
  if (sub === "running") return <Running />;
  if (sub?.startsWith("result")) return <Result kind={sub} />;
  if (sub === "error" || sub === "broken") return <Failed broken={sub === "broken"} />;
  return <Ready showExists={sub === "exists"} />;
}

function DzArt() {
  return (
    <>
      <svg className="fl-dz-border" aria-hidden="true" focusable="false">
            <g filter="url(#hand)">
              <rect x="3" y="3" width="calc(100% - 6px)" height="calc(100% - 6px)" rx="28" />
            </g>
          </svg>
          <svg className="fl-dz-art" viewBox="0 0 160 140" width="160" height="140" aria-hidden="true" focusable="false">
            <g filter="url(#hand)">
              <g className="fl-dz-card">
                <rect x="52" y="6" width="56" height="40" rx="8" transform="rotate(-8 80 26)" style={{ fill: "var(--surface)", stroke: "var(--text)" }} strokeWidth="4" />
                <path d="M66 24h28M68 34h18" transform="rotate(-8 80 26)" stroke="var(--text-muted)" strokeWidth="4" strokeLinecap="round" />
              </g>
              <path d="M30 62h100l-8 66H38z" style={{ fill: "var(--n-cabin)" }} />
              <path d="M24 62h112" strokeWidth="10" strokeLinecap="round" style={{ stroke: "var(--text)" }} />
              <rect x="62" y="84" width="36" height="12" rx="6" style={{ fill: "var(--n-win)" }} />
            </g>
          </svg>
    </>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <BandHead cover="mist">
        <h1 className="fl-h1">Import from Anki</h1>
      </BandHead>
      <main className="fl-page fl-wide fl-import">{children}</main>
    </>
  );
}

function Ready({ showExists }: { showExists: boolean }) {
  const st = useStore();
  const [over, setOver] = useState(false);
  const [asking, setAsking] = useState(showExists);
  const hasNorsk = st.decks.some((d) => d.id === "norsk");

  const pick = () => (hasNorsk ? setAsking(true) : go("/import/running"));
  const drop = (f?: File) => {
    if (f && !f.name.toLowerCase().endsWith(".apkg")) return go("/import/error");
    pick();
  };

  return (
    <Shell>
        <div
          className={`fl-dz${over ? " is-over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); drop(e.dataTransfer.files[0]); }}
        >
          <DzArt />
          <p className="fl-dz-text">Drop your Anki deck (.apkg)</p>
          <Button onPress={pick}>Choose a file</Button>
        </div>
        <div className="fl-import-foot">
          <details className="fl-how">
            <summary>How do I export from Anki?</summary>
            <p>{HELP}</p>
          </details>
          <a className="fl-quietlink" href="https://ankiweb.net/shared/decks" target="_blank" rel="noopener">Find shared decks</a>
        </div>
      <Sheet isOpen={asking} onClose={() => setAsking(false)} title="Norsk ord is already here." small alert>
        <div className="fl-dialog-actions is-stack">
          <Button onPress={() => { setAsking(false); go("/import/running"); }}>Update it</Button>
          <Button variant="secondary" onPress={() => { st.addNorsk(true); setAsking(false); go("/import/running"); }}>Keep both</Button>
          <Button variant="secondary" onPress={() => { setAsking(false); if (showExists) replace("/import"); }}>Cancel</Button>
        </div>
      </Sheet>
    </Shell>
  );
}

function Working({ at }: { at: number }) {
  const nb = "\u00a0";
  return (
    <Shell>
      <div className="fl-work">
        <p className="fl-work-line">Reading Norsk{nb}ord.apkg… {fmt(at)}{nb}of{nb}{fmt(TOTAL)}{nb}cards</p>
        <div className="fl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={TOTAL} aria-valuenow={at}>
          <i style={{ width: `${(at / TOTAL) * 100}%` }} />
        </div>
        <Button variant="secondary" onPress={() => go("/import")}>Cancel</Button>
      </div>
    </Shell>
  );
}

function Running() {
  const st = useStore();
  const [at, setAt] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    const id = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 2600);
      setAt(Math.round(k * TOTAL));
      if (k >= 1) {
        clearInterval(id);
        st.addNorsk(false);
        replace("/import/result");
      }
    }, 80);
    return () => clearInterval(id);
  }, []);
  return <Working at={at} />;
}

function Result({ kind }: { kind: string }) {
  const st = useStore();
  const nohist = kind === "result-nohistory";
  const notes = kind === "result-notes";
  useEffect(() => { st.addNorsk(false); }, []);
  const study = () => { st.setOrigin("/decks"); st.startSession("norsk"); go("/review/norsk"); };
  const stat = (n: string, l: string) => <div><dd>{n}</dd><dt>{l}</dt></div>;
  return (
    <Stage cover="sun" t={0.5} bare className="fl-arrive">
      <h1 className="fl-h1 fl-arrive-name"><span className="fl-arrive-emoji" aria-hidden="true">🇳🇴</span>Imported Norsk ord.</h1>
      {nohist ? (
        <p className="fl-sub fl-center">1,240 cards. No review history, so all start new.</p>
      ) : (
        <>
          <dl className="fl-bignums">
            {stat("1,240", "cards")}
            {stat("38", "images")}
          </dl>
          <p className="fl-sub fl-center fl-kept">Due dates and review history kept for 1,103 cards.</p>
        </>
      )}
      {notes && (
        <p className="fl-arrive-note">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          23 cards kept but hidden · 3 images missing
        </p>
      )}
      <div className="fl-actions is-center">
        <Button onPress={study}>Study now</Button>
        <Button variant="secondary" onPress={() => go("/decks")}>Back to decks</Button>
      </div>
    </Stage>
  );
}

function Failed({ broken }: { broken: boolean }) {
  return (
    <Shell>
      <div className="fl-dz is-error" role="alert">
        <DzArt />
        <p className="fl-dz-text">{broken ? "Banki couldn’t read this file." : "This file isn’t an Anki deck."}</p>
        <p className="fl-dz-sub">{broken ? "Export it again and retry." : "Banki reads .apkg files."}</p>
        <Button onPress={() => go("/import")}>Try another file</Button>
      </div>
    </Shell>
  );
}
