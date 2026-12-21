import { toast } from "sonner";
import type { Engine } from "../engine";
import { download } from "./download";
import { failedLine } from "./failed";
import { apkgFileName } from "./format";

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
