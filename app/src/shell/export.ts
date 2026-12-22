import { toast } from "sonner";
import type { Engine } from "../engine";
import { csvOf, hasMedia } from "./csv";
import { download } from "./download";
import { failedLine } from "./failed";
import { apkgFileName, csvFileName } from "./format";

/** Downloads the deck (with its sub-decks) as an Anki package, then says so. A failure leaves everything as it was. */
export async function exportDeck(engine: Engine, deck: { id: number; name: string }): Promise<void> {
  try {
    download(await engine.exportApkg(deck.id), apkgFileName(deck.name));
    toast(`Exported ${deck.name}.`);
  } catch (e) {
    console.error(e);
    toast.error(failedLine(e, "banki couldn't export that deck."), { action: { label: "Try again", onClick: () => void exportDeck(engine, deck) } });
  }
}

/** Downloads the deck's cards as a CSV file (ADR 0013). */
export async function exportCsv(engine: Engine, deck: { id: number; name: string }): Promise<void> {
  try {
    const rows = await engine.deckRows(deck.id);
    download(new TextEncoder().encode(csvOf(rows)), csvFileName(deck.name));
    toast(hasMedia(rows) ? `Exported ${deck.name}. Pictures and sounds are not in it.` : `Exported ${deck.name}.`);
  } catch (e) {
    console.error(e);
    toast.error(failedLine(e, "banki couldn't export that deck."), { action: { label: "Try again", onClick: () => void exportCsv(engine, deck) } });
  }
}
