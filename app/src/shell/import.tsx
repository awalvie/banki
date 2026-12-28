import { useEffect, useMemo, useRef, useState } from "react";
import { Button as RACButton, DropZone, FileTrigger, type DropZoneProps } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import { Band } from "./Band";
import { previewText } from "./card-html";
import { CardRows, type CardRow } from "./card-rows";
import { Clamp } from "./clamp";
import { backPreview, cardCount, formatCount, pathLabel } from "./format";
import { EXPORT_HELP_TEXT, EXPORT_HELP_URL, importFailure, importingFill, importingLine, importSummary, NOT_SAVED_LINE, SHARED_DECKS_URL, UNDO_IMPORT } from "./import-text";
import { useEngine } from "./engine-context";
import { useImport, type ImportPhase } from "./import-context";
import { failedLine } from "./failed";
import { mediaRefs, type CardText, type ImportMade } from "../engine";
import { defineKeys, useKeys } from "./keys";
import { useNoDrop } from "./media";
import { go, href, replace } from "./route";
import { Sheet } from "./Sheet";

import "./import.css";
import { IconNote } from "./icons";

export const IMPORT_KEYS = defineKeys("Import", [["Escape", ["Esc", "Stop, or back to decks"]]], [["Enter", "Study now, after an import"]]);

const FILE_TYPES = [".apkg", ".colpkg", ".csv", ".tsv", ".txt"];

/** The small drawn box and the card that drops into it. */
function BoxArt() {
  return (
    <>
      <svg className="bk-dz-border" aria-hidden="true" focusable="false">
        <g filter="url(#hand)"><rect x="3" y="3" rx="28" /></g>
      </svg>
      <svg className="bk-dz-art" viewBox="0 0 160 140" width="160" height="140" aria-hidden="true" focusable="false">
        <g filter="url(#hand)">
          <g className="bk-dz-card">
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

function Ready({ failed }: { failed: Extract<ImportPhase, { name: "failed" }> | null }) {
  const { start } = useImport();
  const error = failed && importFailure(failed.error, failed.message);
  const noDrop = useNoDrop();

  const onDrop = async ({ items }: Parameters<NonNullable<DropZoneProps["onDrop"]>>[0]) => {
    const item = items.find((i) => i.kind === "file");
    if (item?.kind === "file") start(await item.getFile(), undefined, failed?.into);
  };

  return (
    <>
      <DropZone className={`bk-dz${error ? " is-error" : ""}`} aria-label="Drop your Anki deck" onDrop={onDrop}>
        <BoxArt />
        <p className="bk-dz-text" role={error ? "alert" : undefined}>{error ? error.title : noDrop ? "Add an Anki deck" : "Drop your Anki file here"}</p>
        {error && <p className="bk-dz-sub">{error.line}</p>}
        <FileTrigger acceptedFileTypes={FILE_TYPES} onSelect={(files) => files?.[0] && start(files[0], undefined, failed?.into)}>
          <Button>{error ? "Try another file" : "Choose a file"}</Button>
        </FileTrigger>
      </DropZone>
      <div className="bk-import-foot">
        <a className="bk-quietlink" href={href({ name: "list" })}>Paste a list or open a CSV</a>
        <details className="bk-how">
          <summary>How do I export from Anki?</summary>
          <p>{EXPORT_HELP_TEXT}</p>
        </details>
        <a className="bk-quietlink" href={SHARED_DECKS_URL} target="_blank" rel="noopener">Find shared decks</a>
      </div>
    </>
  );
}

/** The deck is here already: update it, keep both, or stop. The file waits behind the dialog. */
function HereDialog({ phase }: { phase: Extract<ImportPhase, { name: "here" }> }) {
  const { start, reset } = useImport();
  return (
    <Sheet isOpen alert title={`${pathLabel(phase.deck)} is already here.`} onClose={reset}>
      <p className="bk-dialog-body"><b>Update it</b> keeps your progress. <b>Keep both</b> adds a copy.</p>
      <div className="bk-dialog-actions">
        <Button variant="secondary" onPress={() => start(phase.file, "keepBoth")}>Keep both</Button>
        <Button onPress={() => start(phase.file, "update")}>Update it</Button>
      </div>
    </Sheet>
  );
}

function Working({ phase }: { phase: Extract<ImportPhase, { name: "working" }> }) {
  const { cancel } = useImport();
  const { file, progress } = phase;
  const saving = progress?.step === "writing";
  const line = importingLine(file, progress);
  const fill = importingFill(progress);
  return (
    <div className="bk-work">
      <p className="bk-work-line" role="status">{line}</p>
      <div className="bk-progress" role="progressbar" aria-label="Import progress" aria-valuemin={0} aria-valuemax={progress?.total ?? 0} aria-valuenow={progress?.done ?? 0}>
        <i style={{ width: `${fill * 100}%` }} />
      </div>
      {/* After the write starts, nothing can stop it. */}
      {saving ? <Button variant="secondary" isDisabled>Saving…</Button> : <Button variant="secondary" onPress={cancel}>Cancel</Button>}
    </div>
  );
}

/** One side of a card in the check, with its old text when that is not the same. */
const side = (now: string, was: string) => <>{was !== now && <del>{was || "–"}</del>}{now}</>;
const words = (card: CardText) => {
  const front = previewText(card.front, 200);
  return { front, back: backPreview(front, previewText(card.back, 200), 200) };
};
const mediaOf = (card: CardText) => {
  const { images, sounds } = mediaRefs(card.front + card.back);
  return [...images, "", ...sounds].join("\n");
};
/** What changes when the words stay the same. */
const unseen = (card: CardText, was: CardText) =>
  mediaOf(card) !== mediaOf(was) ? "Sound or picture" : card.front !== was.front || card.back !== was.back ? "Formatting" : "Hidden field";
const changedRow = (card: CardText & { was: CardText }): CardRow => {
  const [now, was] = [words(card), words(card.was)];
  const same = now.front === was.front && now.back === was.back;
  return { front: side(now.front, was.front), back: <>{side(now.back, was.back)}{same && <small>{unseen(card, card.was)}</small>}</> };
};

const RowsHead = ({ label, n }: { label: string; n: number }) => <h2>{label}<span>{formatCount(n)}</span></h2>;

/** What comes in, before anything is saved. */
function Check({ phase, onCancel }: { phase: Extract<ImportPhase, { name: "check" }>; onCancel: () => void }) {
  const { confirm } = useImport();
  const { found } = phase;
  const { added, updated, kept } = found.update!;
  const { first, only, listed, notes } = importSummary(found);
  const { cards } = found;
  const newRows = useMemo(() => cards!.added.map(words), [cards]);
  const changedRows = useMemo(() => cards!.changed.map(changedRow), [cards]);
  const progressRows = useMemo(() => cards!.progress.map(words), [cards]);
  const changed = updated - cards!.progressCount;
  const none = added + updated === 0;
  const cta = added === 0 ? `Change ${cardCount(updated)}` : updated === 0 ? `Add ${cardCount(added)}` : `Add ${formatCount(added)}, change ${formatCount(updated)}`;
  const lines = [kept > 0 && `${formatCount(kept)} the same`, ...notes].filter(Boolean);
  return (
    <div className="bk-check-import">
      <h2 className="bk-h2 bk-check-title">
        {only && first && <span aria-hidden="true">{first.emoji}</span>}
        <span data-uicheck-user>{only ? pathLabel(only.name) : `${formatCount(listed.length)} decks`}</span>
      </h2>
      {none && <p className="bk-check-line" role="status">Nothing new.</p>}
      {added > 0 && <CardRows label="New cards" head={<RowsHead label="New" n={added} />} rows={newRows} total={added} />}
      {changed > 0 && <CardRows label="Changed cards" head={<RowsHead label="Changed" n={changed} />} rows={changedRows} total={changed} />}
      {cards!.progressCount > 0 && <CardRows label="Cards with newer progress" head={<RowsHead label="Progress" n={cards!.progressCount} />} rows={progressRows} total={cards!.progressCount} />}
      {lines.length > 0 && <p className="bk-check-line">{lines.join(" · ")}</p>}
      <div className="bk-actions bk-check-actions">
        <Button variant="secondary" autoFocus={none} onPress={onCancel}>{none ? "Back" : "Cancel"}</Button>
        {!none && <Button autoFocus onPress={confirm}>{cta}</Button>}
      </div>
    </div>
  );
}

export function ImportScreen() {
  const { phase, cancel, reset } = useImport();
  /** Out of the check: to the import of the deck you came from, or to the drop zone. */
  const leaveCheck = () => {
    if (phase.name !== "check") return;
    if (phase.into !== undefined) replace({ name: "list", deck: phase.into });
    reset();
  };
  // An error belongs to one visit: coming back to the screen shows a fresh drop zone.
  useEffect(() => reset, [reset]);
  // A cancel takes the Cancel button away: hand focus to the choose-file button.
  const was = useRef(phase.name);
  useEffect(() => {
    if (was.current === "working" && phase.name === "ready") document.querySelector<HTMLElement>(".bk-dz button")?.focus();
    was.current = phase.name;
  }, [phase.name]);
  useKeys(IMPORT_KEYS, { Escape: () => (phase.name === "working" ? cancel() : phase.name === "check" ? leaveCheck() : go({ name: "decks" })) });
  return (
    <>
      <Band cover="mist"><h1 className="bk-h1">Import from Anki</h1></Band>
      <main className="bk-page bk-import">
        {/* While the question is open, nothing else shows behind it. */}
        {phase.name === "working" ? <Working phase={phase} /> : phase.name === "here" ? null : phase.name === "check" ? <Check phase={phase} onCancel={leaveCheck} /> : <Ready failed={phase.name === "failed" ? phase : null} />}
        {phase.name === "here" && <HereDialog phase={phase} />}
      </main>
    </>
  );
}

/** "Undo import", while no card of the import was reviewed. The decks page follows. */
function UndoImport({ made }: { made: ImportMade }) {
  const { engine, change, changes } = useEngine();
  const { forget } = useImport();
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.canUndoImport(made).then((yes) => live && setCan(yes), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, made, changes]);
  if (!can) return null;
  const undo = async () => {
    setBusy(true);
    try {
      if (await change((e) => e.undoImport(made))) {
        toast(UNDO_IMPORT.done);
        go({ name: "decks" });
        forget();
      } else toast(UNDO_IMPORT.reviewed);
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, UNDO_IMPORT.failed));
    }
    setBusy(false);
  };
  return <RACButton className="bk-textaction bk-undo-import" isDisabled={busy} onPress={() => void undo()}>{busy ? UNDO_IMPORT.busy : UNDO_IMPORT.label}</RACButton>;
}

/** How many decks the result names. The others are one line: "and 28 more". */
const LISTED = 3;

/** What the import brought in: a calm arrival on the deck's scene. */
export function ImportedScreen() {
  const { result } = useImport();
  const { mode } = useEngine();
  useKeys(IMPORT_KEYS, { Escape: () => go({ name: "decks" }) });
  // After a reload there is no result to show.
  useEffect(() => { if (!result) replace({ name: "decks" }); }, [result]);
  if (!result) return null;

  const { update } = result;
  const { first, study, only, listed, title, progressKept, hiddenLine, notes: allNotes } = importSummary(result);
  // With nothing to study, the note about hidden cards is the main line.
  const none = hiddenLine !== null && !study;
  const notes = none ? allNotes.filter((n) => n !== hiddenLine) : [...allNotes];
  if (mode === "memory") notes.push(NOT_SAVED_LINE);
  const stat = (n: number, label: string) => <div><dd>{formatCount(n)}</dd><dt>{label}</dt></div>;

  return (
    <Stage cover={(study ?? first)?.cover ?? "sun"} progress={0.5} className="bk-arrive">
      <h1 className="bk-h1 bk-arrive-name">
        {first && <span className="bk-arrive-emoji" aria-hidden="true">{(study ?? first).emoji}</span>}
        {only ? (
          <span><Clamp text={pathLabel(only.name)} /> {update ? "updated" : "is in"}.</span>
        ) : (
          <span>{title}</span>
        )}
      </h1>
      {!only && (
        <ul className="bk-arrive-decks" data-uicheck-user>
          {listed.slice(0, LISTED).map((d) => (
            <li key={d.id}>
              <span className="bk-clamp" title={pathLabel(d.name)}>{pathLabel(d.name)}</span> <span className="bk-arrive-count">{cardCount(d.cards)}</span>
            </li>
          ))}
          {listed.length > LISTED && <li className="bk-arrive-more">and {formatCount(listed.length - LISTED)} more</li>}
        </ul>
      )}
      {none ? (
        <p className="bk-kept">{hiddenLine}</p>
      ) : update ? (
        <>
          <dl className="bk-bignums">
            {update.added > 0 && stat(update.added, "new")}
            {update.updated > 0 && stat(update.updated, "changed")}
            {update.kept > 0 && stat(update.kept, "the same")}
          </dl>
          <p className="bk-kept">Your progress stays.</p>
        </>
      ) : (
        <>
          {only ? (
            <p className="bk-kept">{cardCount(only.cards)} · {progressKept ? "progress kept" : "all new"}</p>
          ) : <p className="bk-kept">{progressKept ? "Progress kept" : `${cardCount(listed.reduce((n, d) => n + d.cards, 0))} · all new`}</p>}
          {!progressKept && (
            <a className="bk-quietlink bk-tip" href={EXPORT_HELP_URL} target="_blank" rel="noopener">Keep your progress next time</a>
          )}
        </>
      )}
      {notes.length > 0 && (
        <p className="bk-arrive-note">
          <IconNote />
          <span>{notes.map((n) => <span key={n} className="bk-arrive-line">{n}</span>)}</span>
        </p>
      )}
      <div className="bk-actions is-center">
        {/* The main button has focus, so Enter presses it. The ring shows for keyboard users only. */}
        {study && <Button autoFocus onPress={() => go({ name: "review", id: study.id })}>Study now</Button>}
        <Button autoFocus={!study} variant={study ? "secondary" : "primary"} onPress={() => go({ name: "decks" })}>Back to decks</Button>
      </div>
      {result.made && <UndoImport made={result.made} />}
    </Stage>
  );
}
