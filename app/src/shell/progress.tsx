import { useEffect, useState, type ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import type { Progress } from "../engine";
import { Band } from "./Band";
import { DeckGone } from "./deck-gone";
import { DeckPath } from "./deck-path";
import { MoveSheet } from "./deck-picker";
import { Decks } from "./decks";
import { useEngine } from "./engine-context";
import { formatCount, pathLabel } from "./format";
import { defineKeys, useKeys } from "./keys";
import { Bars } from "./progress-chart";
import { comingBars, doneBars, NOTHING_COMING, NOTHING_DONE, recallLine, recallPercent, STAGE_LABEL, stageParts, todayNumbers } from "./progress-words";
import { go, href, replace } from "./route";
import "./progress.css";
import { IconBack, IconCaret } from "./icons";

export const PROGRESS_KEYS = defineKeys("Progress", [["Escape", ["Esc", "Back"]]], [["← / →", "Move along a chart"]]);

const ALL = "All decks";

function Block({ id, title, className = "", children }: { id: string; title: string; className?: string; children: ReactNode }) {
  return (
    <section className={`bk-prog ${className}`} aria-labelledby={id}>
      <h2 id={id} className="bk-h2">{title}</h2>
      {children}
    </section>
  );
}

/** A bar of parts, in SVG as the other charts. A small part is still 2% wide, so it shows. */
function PartsBar({ parts }: { parts: { key: string; share: number }[] }) {
  const widths = parts.map(({ share }) => Math.max(share * 100, share > 0 ? 2 : 0));
  const scale = Math.min(1, 100 / widths.reduce((sum, w) => sum + w, 0));
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((sum, w) => sum + w, 0) * scale);
  return (
    <svg className="bk-stage-bar" width="100%" height="16" aria-hidden="true">
      {parts.map(({ key }, i) => <rect key={key} className={`is-${key}`} x={`${starts[i]}%`} width={`${widths[i] * scale}%`} height="16" />)}
      {starts.slice(1).map((x) => <rect key={x} className="bk-stage-gap" x={`${x}%`} width="3" height="16" />)}
    </svg>
  );
}

function Recall({ percent, reviews }: { percent: number; reviews: number }) {
  return (
    <Block id="prog-recall" title="Remembered">
      <p className="bk-prog-big">{percent}% <span>{recallLine(reviews)}</span></p>
      <PartsBar parts={[{ key: "long", share: percent / 100 }]} />
    </Block>
  );
}

function Today({ progress }: { progress: Progress }) {
  return (
    <Block id="prog-today" title="Today" className="bk-prog-wide">
      <dl className="bk-today">
        {todayNumbers(progress).map(({ value, label }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </Block>
  );
}

function Coming({ coming }: { coming: Progress["coming"] }) {
  return (
    <Block id="prog-coming" title="Due">
      {coming.some((d) => d.cards > 0) ? <Bars label="Cards due, by day" unit="Cards" {...comingBars(coming)} /> : <p className="bk-prog-line">{NOTHING_COMING}</p>}
    </Block>
  );
}

function Stages({ stages, className }: { stages: Progress["stages"]; className?: string }) {
  const { bar, numbers } = stageParts(stages);
  return (
    <Block id="prog-stages" title="Cards" className={className}>
      {bar.length > 0 && <PartsBar parts={bar} />}
      <dl className={`bk-today ${bar.length > 0 ? "bk-stages" : ""}`}>
        {numbers.map(({ key, cards }) => <div key={key} className={`is-${key}`}><dt>{STAGE_LABEL[key]}</dt><dd>{formatCount(cards)}</dd></div>)}
      </dl>
    </Block>
  );
}

function Done({ done }: { done: Progress["done"] }) {
  return (
    <Block id="prog-done" title="Done">
      {done.some((d) => d.cards > 0) ? <Bars label="Cards done, by day" unit="Cards and time" {...doneBars(done)} /> : <p className="bk-prog-line">{NOTHING_DONE}</p>}
    </Block>
  );
}

export function ProgressScreen({ id }: { id?: number }) {
  const { engine, status, flat, decks, changes } = useEngine();
  const deck = id === undefined ? undefined : flat.find((d) => d.id === id);
  const gone = id !== undefined && !deck;
  // With the deck it is for, so the numbers of one deck are never shown as another's.
  const [shown, setShown] = useState<{ id?: number; progress: Progress } | null>(null);

  useEffect(() => {
    if (!engine || gone) return;
    let live = true;
    engine.progress(id).then((progress) => live && setShown({ id, progress }), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, id, gone, changes]);

  const [picking, setPicking] = useState(false);
  useKeys(PROGRESS_KEYS, { Escape: () => go(id === undefined ? { name: "decks" } : { name: "deck", id }) });

  if (status === "loading") return null;
  // Decks says why they could not be opened.
  if (status !== "ready") return <Decks />;
  if (gone) return <DeckGone />;

  const cards = deck ? deck.cards : decks.reduce((sum, d) => sum + d.cards, 0);
  const progress = shown && shown.id === id ? shown.progress : null;
  const percent = progress && recallPercent(progress.recall);
  return (
    <>
      <Band cover={deck?.cover ?? "mist"}>
        {deck && (
          <a className="bk-back" href={href({ name: "deck", id: deck.id })}>
            <IconBack />
            <span data-uicheck-user>{deck.name}</span>
          </a>
        )}
        <h1 className="bk-h1">Progress</h1>
        {flat.length > 0 && (
          <div className="bk-scope">
            <RACButton className="bk-select" aria-label={`Deck: ${deck ? pathLabel(deck.path) : ALL}`} aria-haspopup="dialog" onPress={() => setPicking(true)}>
              {deck ? <span><span aria-hidden="true">{deck.emoji}</span><DeckPath text={pathLabel(deck.path)} /></span> : <span>{ALL}</span>}
              <IconCaret />
            </RACButton>
          </div>
        )}
      </Band>
      {picking && (
        <MoveSheet
          title="Deck" decks={flat} top={ALL} onClose={() => setPicking(false)}
          onPick={(to) => { setPicking(false); replace({ name: "progress", id: to?.id }); }}
        />
      )}
      <main className="bk-page">
        {cards === 0 ? (
          <section className="bk-empty">
            <h2 className="bk-h2">No cards yet.</h2>
            {flat.length === 0 && <div className="bk-actions"><Button onPress={() => go({ name: "import" })}>Import from Anki</Button></div>}
          </section>
        ) : progress && (
          <div className="bk-progs" key={id ?? "all"}>
            <Today progress={progress} />
            <Done done={progress.done} />
            <Coming coming={progress.coming} />
            {/* With too few reviews a percentage says nothing, so it is not there. */}
            <Stages stages={progress.stages} className={percent === null ? "bk-prog-wide" : ""} />
            {percent !== null && <Recall percent={percent} reviews={progress.recall.reviews} />}
          </div>
        )}
      </main>
    </>
  );
}
