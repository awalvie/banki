import { useEffect, useRef } from "react";
import { DropZone, FileTrigger, type DropZoneProps } from "react-aria-components";
import { Button } from "../components/Button";
import { Stage } from "../components/Stage";
import type { ImportedDeck } from "../engine";
import { Band } from "./Band";
import { cardCount, formatCount, pathLabel } from "./format";
import { useImport, type ImportPhase } from "./import-context";
import { defineKeys, useKeys } from "./keys";
import { useNoDrop } from "./media";
import { go, replace } from "./route";
import { Sheet } from "./Sheet";

import "./import.css";

export const IMPORT_KEYS = defineKeys("Import", [["Escape", ["Esc", "Stop the import, or back to decks"]]]);

const FILE_TYPES = [".apkg", ".colpkg"];
const HELP = "In Anki: File → Export → Anki Deck Package. Tick 'Include scheduling information' to keep your progress.";
const EXPORT_HELP = "https://docs.ankiweb.net/exporting.html";
const NBSP = "\u00a0";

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

/** What the zone says for each error from the import. Any other error is a fault in banki, not in the file. */
const FAILED: Record<string, (message: string) => { title: string; line: string }> = {
  BrokenFile: () => ({ title: "banki couldn't read this file.", line: "It looks cut off or damaged. Export it from Anki again and try once more." }),
  NotAnAnkiDeck: () => ({ title: "This file isn't an Anki deck.", line: "banki reads .apkg files exported from Anki." }),
  TooLarge: () => ({ title: "This deck is too big for banki.", line: "Split it into smaller decks in Anki and export them one by one." }),
  TooOld: () => ({ title: "This deck uses Anki's old scheduler.", line: "In Anki, upgrade the scheduler, then export the deck again." }),
  OutOfRoom: (message) => ({ title: message, line: "Free some space on this device and try again. Nothing was saved." }),
  StorageBlocked: (message) => ({ title: message, line: "Allow this site to store data in your browser settings, then try again." }),
};
const BROKEN = { title: "Something went wrong in banki.", line: "Your file is fine. Reload the page and try again." };

function Ready({ failed }: { failed: Extract<ImportPhase, { name: "failed" }> | null }) {
  const { start } = useImport();
  const error = failed && (FAILED[failed.error]?.(failed.message) ?? BROKEN);
  const noDrop = useNoDrop();

  const onDrop = async ({ items }: Parameters<NonNullable<DropZoneProps["onDrop"]>>[0]) => {
    const item = items.find((i) => i.kind === "file");
    if (item?.kind === "file") start(await item.getFile());
  };

  return (
    <>
      <DropZone className={`bk-dz${error ? " is-error" : ""}`} aria-label="Drop your Anki deck" onDrop={onDrop}>
        <BoxArt />
        <p className="bk-dz-text" role={error ? "alert" : undefined}>{error ? error.title : noDrop ? "Choose your Anki deck (.apkg)" : "Drop your Anki deck (.apkg)"}</p>
        {error && <p className="bk-dz-sub">{error.line}</p>}
        <FileTrigger acceptedFileTypes={FILE_TYPES} onSelect={(files) => files?.[0] && start(files[0])}>
          <Button>{error ? "Try another file" : "Choose a file"}</Button>
        </FileTrigger>
      </DropZone>
      <div className="bk-import-foot">
        <details className="bk-how">
          <summary>How do I export from Anki?</summary>
          <p>{HELP}</p>
        </details>
        <a className="bk-quietlink" href="https://ankiweb.net/shared/decks" target="_blank" rel="noopener">Find shared decks</a>
      </div>
    </>
  );
}

/** The deck is here already: update it, keep both, or stop. The file waits behind the dialog. */
function HereDialog({ phase }: { phase: Extract<ImportPhase, { name: "here" }> }) {
  const { start, reset } = useImport();
  return (
    <Sheet isOpen alert title={`${pathLabel(phase.deck)} is already here.`} onClose={reset}>
      <p className="bk-dialog-body"><b>Update it</b> brings in the new text and keeps your progress. <b>Keep both</b> adds the deck again as a copy.</p>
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
  const name = file.replaceAll(" ", NBSP);
  const saving = progress?.step === "writing";
  const verb = progress?.step === "planning" ? "Preparing" : "Reading";
  const count = progress && !saving && `${formatCount(progress.done)}${NBSP}of${NBSP}${formatCount(progress.total)}${NBSP}${progress.step === "media" ? "files" : "cards"}`;
  const line = saving ? `Saving ${name}…` : `${verb} ${name}…${count ? ` ${count}` : ""}`;
  const fill = saving ? 1 : progress && progress.total > 0 ? progress.done / progress.total : 0;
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

export function ImportScreen() {
  const { phase, cancel, reset } = useImport();
  // An error belongs to one visit: coming back to the screen shows a fresh drop zone.
  useEffect(() => reset, [reset]);
  // A cancel takes the Cancel button away: hand focus to the choose-file button.
  const was = useRef(phase.name);
  useEffect(() => {
    if (was.current === "working" && phase.name === "ready") document.querySelector<HTMLElement>(".bk-dz button")?.focus();
    was.current = phase.name;
  }, [phase.name]);
  useKeys(IMPORT_KEYS, { Escape: () => (phase.name === "working" ? cancel() : go({ name: "decks" })) });
  return (
    <>
      <Band cover="mist"><h1 className="bk-h1">Import from Anki</h1></Band>
      <main className="bk-page bk-import">
        {phase.name === "working" ? <Working phase={phase} /> : <Ready failed={phase.name === "failed" ? phase : null} />}
        {phase.name === "here" && <HereDialog phase={phase} />}
      </main>
    </>
  );
}

/** What the import brought in: a calm arrival on the deck's scene. */
export function ImportedScreen() {
  const { result } = useImport();
  useKeys(IMPORT_KEYS, { Escape: () => go({ name: "decks" }) });
  // After a reload there is no result to show.
  useEffect(() => { if (!result) replace({ name: "decks" }); }, [result]);
  if (!result) return null;

  const { decks, hasScheduling, update } = result;
  const total = (pick: (d: ImportedDeck) => number) => decks.reduce((n, d) => n + pick(d), 0);
  const cards = total((d) => d.cards);
  const withHistory = total((d) => d.withHistory);
  const media = total((d) => d.media);
  const missingImages = total((d) => d.missingImages);
  const missingSounds = total((d) => d.missingSounds);
  const hidden = total((d) => d.cannotShow);
  const skipped = update?.skipped ?? 0;
  // A parent deck with no cards of its own is not worth a line.
  const listed = decks.some((d) => d.cards > 0) ? decks.filter((d) => d.cards > 0) : decks;
  const first = listed[0];
  const [only] = listed.length === 1 ? listed : [];
  const notes = [
    hidden > 0 && `${formatCount(hidden)} ${hidden === 1 ? "card" : "cards"} banki can't show yet. They are kept and will come back in an export.`,
    skipped > 0 && `${formatCount(skipped)} ${skipped === 1 ? "card was" : "cards were"} left alone: the card type is not the same as in banki.`,
    missingImages > 0 && `${formatCount(missingImages)} ${missingImages === 1 ? "image was" : "images were"} missing from the file.`,
    missingSounds > 0 && `${formatCount(missingSounds)} ${missingSounds === 1 ? "sound was" : "sounds were"} missing from the file.`,
  ].filter(Boolean);
  const stat = (n: number, label: string) => <div><dd>{formatCount(n)}</dd><dt>{label}</dt></div>;

  return (
    <Stage cover={first?.cover ?? "sun"} progress={0.5} className="bk-arrive">
      <h1 className="bk-h1 bk-arrive-name">
        {first && <span className="bk-arrive-emoji" aria-hidden="true">{first.emoji}</span>}
        {update ? "Updated" : "Imported"} {only ? `${pathLabel(only.name)}.` : `${listed.length} decks.`}
      </h1>
      {!only && (
        <ul className="bk-arrive-decks">
          {listed.map((d) => <li key={d.id}>{pathLabel(d.name)} · {cardCount(d.cards)}</li>)}
        </ul>
      )}
      {update ? (
        <>
          <dl className="bk-bignums">
            {stat(update.updated, "updated")}
            {stat(update.added, "added")}
            {stat(update.kept, "kept")}
          </dl>
          <p className="bk-kept">Text from the file where it was newer. Your newer progress stays.</p>
        </>
      ) : (
        <>
          {/* A list of decks has its card counts already: the big number would say it twice. */}
          {(only || media > 0) && (
            <dl className="bk-bignums">
              {only && stat(cards, cards === 1 ? "card" : "cards")}
              {media > 0 && stat(media, "media files")}
            </dl>
          )}
          <p className="bk-kept">{hasScheduling && withHistory > 0 ? `Due dates and review history kept for ${cardCount(withHistory)}.` : "No review history, so every card starts as new."}</p>
          {!(hasScheduling && withHistory > 0) && (
            <p className="bk-tip">
              Next time, tick ‘Include scheduling information’ when you export, to keep your progress.{" "}
              <a className="bk-quietlink" href={EXPORT_HELP} target="_blank" rel="noopener">How do I export from Anki?</a>
            </p>
          )}
        </>
      )}
      {notes.length > 0 && (
        <p className="bk-arrive-note">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          <span>{notes.map((n) => <span key={String(n)} className="bk-arrive-line">{n}</span>)}</span>
        </p>
      )}
      <div className="bk-actions is-center">
        <Button onPress={() => first && go({ name: "review", id: first.id })}>Study now</Button>
        <Button variant="secondary" onPress={() => go({ name: "decks" })}>Back to decks</Button>
      </div>
    </Stage>
  );
}
