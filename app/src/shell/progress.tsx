import { useEffect, useState, type ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import { MIN_REVIEWS, type Progress } from "../engine";
import { Band } from "./Band";
import { MoveSheet } from "./deck-picker";
import { Decks } from "./decks";
import { useEngine } from "./engine-context";
import { cardCount, formatCount, pathLabel } from "./format";
import { defineKeys, useKeys } from "./keys";
import { Bars } from "./progress-chart";
import { comingLine, dayName, recallPercent, reviewCount, STAGE_LABEL, timeText } from "./progress-words";
import { go, href, replace } from "./route";
import "./progress.css";

export const PROGRESS_KEYS = defineKeys("Progress", [["Escape", ["Esc", "Back"]]], [["← / →", "Move along a chart"]]);

const ALL = "All decks";

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="bk-prog" aria-labelledby={id}>
      <h2 id={id} className="bk-h2">{title}</h2>
      {children}
    </section>
  );
}

function Recall({ recall }: { recall: Progress["recall"] }) {
  const percent = recallPercent(recall);
  return (
    <Block id="prog-recall" title="How well you remember">
      {percent === null ? (
        <p className="bk-prog-line">Not enough reviews yet: {formatCount(recall.reviews)} of the {MIN_REVIEWS} needed, in the last 30 days.</p>
      ) : (
        <>
          <p className="bk-prog-big">{percent}%</p>
          <p className="bk-prog-line">of {reviewCount(recall.reviews)} of known cards were not Again, in the last 30 days.</p>
        </>
      )}
    </Block>
  );
}

function Coming({ coming }: { coming: Progress["coming"] }) {
  const total = coming.reduce((sum, d) => sum + d.cards, 0);
  return (
    <Block id="prog-coming" title="Coming">
      {total === 0 ? <p className="bk-prog-line">Nothing due in the next 30 days.</p> : (
        <>
          <p className="bk-prog-line">{comingLine(total)}</p>
          <Bars
            label="Cards due, by day" unit="Cards" start={0} from="Today" to={dayName(coming.at(-1)!.day)}
            bars={coming.map((d, i) => ({ value: d.cards, name: i === 0 ? "Today" : dayName(d.day), text: cardCount(d.cards) }))}
          />
          <p className="bk-prog-note">Today holds the overdue cards. New cards are not counted.</p>
        </>
      )}
    </Block>
  );
}

function Stages({ stages }: { stages: Progress["stages"] }) {
  const rows = (Object.keys(STAGE_LABEL) as (keyof Progress["stages"])[]).filter((k) => k !== "paused" || stages.paused > 0);
  const max = Math.max(1, ...rows.map((k) => stages[k]));
  return (
    <Block id="prog-stages" title="Where your cards are">
      <dl className="bk-stages">
        {rows.map((k) => (
          <div key={k}>
            <dt>{STAGE_LABEL[k]}</dt>
            <dd>{formatCount(stages[k])}</dd>
            <dd className="bk-stage-track" aria-hidden="true">{stages[k] > 0 && <span style={{ width: `${(stages[k] / max) * 100}%` }} />}</dd>
          </div>
        ))}
      </dl>
    </Block>
  );
}

function Done({ done }: { done: Progress["done"] }) {
  const ms = done.reduce((sum, d) => sum + d.ms, 0);
  const any = done.some((d) => d.cards > 0);
  const name = (i: number) => (i === done.length - 1 ? "Today" : dayName(done[i].day));
  const chart = (label: string, unit: string, value: (d: Progress["done"][number]) => number, text: (d: Progress["done"][number]) => string) => (
    <>
      <h3 className="bk-prog-sub">{label}</h3>
      <Bars label={`${label}, by day`} unit={unit} start={done.length - 1} from={dayName(done[0].day)} to="Today" bars={done.map((d, i) => ({ value: value(d), name: name(i), text: text(d) }))} />
    </>
  );
  return (
    <Block id="prog-done" title="What you did">
      {!any ? <p className="bk-prog-line">No reviews in the last 30 days.</p> : (
        <>
          <p className="bk-prog-line">{timeText(ms)} in the last 30 days.</p>
          {chart("Cards a day", "Cards", (d) => d.cards, (d) => cardCount(d.cards))}
          {chart("Time a day", "Time", (d) => d.ms, (d) => timeText(d.ms))}
        </>
      )}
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
  if (gone) {
    return (
      <main className="bk-page">
        <section className="bk-empty">
          <h1 className="bk-h2">That deck isn't here.</h1>
          <p><a className="bk-textlink" href={href({ name: "decks" })}>Back to decks</a></p>
        </section>
      </main>
    );
  }

  const cards = deck ? deck.cards : decks.reduce((sum, d) => sum + d.cards, 0);
  const progress = shown && shown.id === id ? shown.progress : null;
  return (
    <>
      <Band cover={deck?.cover ?? "mist"}>
        {deck && (
          <a className="bk-back" href={href({ name: "deck", id: deck.id })}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
            Deck
          </a>
        )}
        <h1 className="bk-h1">Progress</h1>
        {flat.length > 0 && (
          <div className="bk-scope">
            <RACButton className="bk-select" aria-label={`Deck: ${deck ? pathLabel(deck.path) : ALL}`} aria-haspopup="dialog" onPress={() => setPicking(true)}>
              {deck ? <span data-uicheck-user>{deck.emoji} {pathLabel(deck.path)}</span> : <span>{ALL}</span>}
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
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
            {flat.length === 0 && <Button onPress={() => go({ name: "import" })}>Import from Anki</Button>}
          </section>
        ) : progress && (
          <>
            <Recall recall={progress.recall} />
            <Coming coming={progress.coming} />
            <Stages stages={progress.stages} />
            <Done done={progress.done} />
          </>
        )}
      </main>
    </>
  );
}
