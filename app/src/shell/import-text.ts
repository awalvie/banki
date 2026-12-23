// What the Import screens say. The web and the phone app both read it, so the words are the same.
import type { ImportProgress, ImportResult, ImportedDeck } from "../engine";
import { cardCount, formatCount, pathLabel } from "./format";

export const UNDO_IMPORT = { label: "Undo import", busy: "Removing…", done: "Import removed.", reviewed: "You reviewed a card of this import, so it stays.", failed: "banki couldn't undo the import." };

export const EXPORT_HELP_TEXT = "In Anki: File → Export → Anki Deck Package. Tick 'Include scheduling information' to keep your progress.";
export const EXPORT_HELP_URL = "https://docs.ankiweb.net/exporting.html";
export const SHARED_DECKS_URL = "https://ankiweb.net/shared/decks";
const NBSP = "\u00a0";

/** Memory mode: said on Decks and on the import result. */
export const NOT_SAVED_LINE = "Decks aren't saved in this window. They're gone when you close it.";

/** What the screen says for each error from the import. Any other error is a fault in banki, not in the file. */
const FAILED: Record<string, (message: string) => { title: string; line: string }> = {
  BrokenFile: () => ({ title: "banki couldn't read this file.", line: "It looks cut off or damaged. Export it from Anki again and try once more." }),
  NotAnAnkiDeck: () => ({ title: "This file isn't an Anki deck.", line: "banki reads .apkg and .colpkg files from Anki." }),
  TooLarge: () => ({ title: "This deck is too big for banki.", line: "Split it into smaller decks in Anki and export them one by one." }),
  TooOld: () => ({ title: "This deck uses Anki's old scheduler.", line: "In Anki, upgrade the scheduler, then export the deck again." }),
  OutOfRoom: (message) => ({ title: message, line: "Free some space on this device and try again. Nothing was saved." }),
  StorageBlocked: (message) => ({ title: message, line: "Allow this site to store data in your browser settings, then try again." }),
};

/** `again` is what to do after a fault in banki: "Reload the page" on the web. */
export const importFailure = (name: string, message: string, again = "Reload the page and try again.") =>
  FAILED[name]?.(message) ?? { title: "Something went wrong in banki.", line: `Your file is fine. ${again}` };

/** The live line while an import runs: `Reading Norsk ord.apkg… 820 of 1,240 cards`. */
export function importingLine(file: string, progress: ImportProgress | null): string {
  const name = file.replaceAll(" ", NBSP);
  if (progress?.step === "writing") return `Saving ${name}…`;
  const verb = progress?.step === "planning" ? "Preparing" : "Reading";
  const count = progress && `${formatCount(progress.done)}${NBSP}of${NBSP}${formatCount(progress.total)}${NBSP}${progress.step === "media" ? "files" : "cards"}`;
  return `${verb} ${name}…${count ? ` ${count}` : ""}`;
}

/** How full the progress bar is, 0 to 1. */
export const importingFill = (progress: ImportProgress | null) =>
  progress?.step === "writing" ? 1 : progress && progress.total > 0 ? progress.done / progress.total : 0;

/** What the result screen shows. */
export function importSummary({ decks, hasScheduling, update }: ImportResult) {
  const total = (pick: (d: ImportedDeck) => number) => decks.reduce((n, d) => n + pick(d), 0);
  const withHistory = total((d) => d.withHistory);
  const missingImages = total((d) => d.missingImages);
  const missingSounds = total((d) => d.missingSounds);
  const hidden = total((d) => d.cannotShow);
  const skipped = update?.skipped ?? 0;
  // A parent deck with no cards of its own is not worth a line.
  const listed = decks.some((d) => d.cards > 0) ? decks.filter((d) => d.cards > 0) : decks;
  const only = listed.length === 1 ? listed[0] : undefined;
  // The deck Study now opens: the first with a card to show. None when banki can show no card of the file.
  const study = listed.find((d) => d.cards > d.cannotShow);
  const hiddenLine = hidden > 0 ? `${cardCount(hidden)} banki can't show yet. An export keeps ${hidden === 1 ? "it" : "them"}.` : null;
  return {
    first: listed[0],
    study,
    /** The note about cards banki cannot show. It is one of `notes`. */
    hiddenLine,
    only,
    listed,
    title: only ? `${pathLabel(only.name)} ${update ? "updated" : "is in"}.` : `${formatCount(listed.length)} decks ${update ? "updated" : "are in"}.`,
    deckLines: listed.map((d) => ({ id: d.id, text: `${pathLabel(d.name)} · ${cardCount(d.cards)}` })),
    progressKept: hasScheduling && withHistory > 0,
    notes: [
      hiddenLine,
      skipped > 0 && `${cardCount(skipped)} skipped: a different card type.`,
      missingImages > 0 && `${formatCount(missingImages)} ${missingImages === 1 ? "image" : "images"} missing.`,
      missingSounds > 0 && `${formatCount(missingSounds)} ${missingSounds === 1 ? "sound" : "sounds"} missing.`,
    ].filter((n): n is string => Boolean(n)),
  };
}
