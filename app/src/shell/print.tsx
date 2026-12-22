import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import type { DeckRowOfCard } from "../engine";
import { CardContent } from "./CardContent";
import { CardSides } from "./card-sides";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { cardCount, formatCount } from "./format";
import { IconBack } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { go, href } from "./route";
import "./print.css";

export const PRINT_KEYS = defineKeys("Print", [["Escape", ["Esc", "Back"]]]);

/** Cards on one page. More than this makes the browser slow to lay out and to print. */
export const PRINT_AT_ONCE = 1000;

/** The room for a formula in one column on paper, in CSS pixels: half of an A4 or Letter page, less the margins. */
const COLUMN = 320;

/** The smallest a formula gets on screen, as a share of its size: smaller is not read. Then it scrolls. */
const SMALLEST = 0.7;

type Formula = HTMLElement | MathMLElement;

/** How wide a formula is at full size. */
function fullWidth(math: Formula): number {
  math.style.setProperty("zoom", "1");
  math.style.width = "max-content";
  const wide = math.getBoundingClientRect().width;
  math.style.width = "";
  math.style.removeProperty("zoom");
  return wide;
}

/** A formula wider than its column would be cut on paper. It gets the size that makes it fit, for the print only. */
function fitFormulas() {
  for (const math of document.querySelectorAll<Formula>(".bk-sheet-table math")) {
    const wide = fullWidth(math);
    if (wide > COLUMN) math.style.setProperty("--fit", String(COLUMN / wide));
  }
}

/** Waits until the pictures and the maths of the page are there, for 10 seconds at most. */
async function settled() {
  const end = Date.now() + 10_000;
  while (document.querySelector(".bk-print .bk-maths-wait, .bk-print img:not([src])") && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  await Promise.all([...document.querySelectorAll<HTMLImageElement>(".bk-print img")].map((img) => img.decode().catch(() => {})));
  await document.fonts.ready;
}

/** Card text on paper: no play buttons. */
const SilentContent = (props: { html: string; className?: string }) => <CardContent {...props} silent />;

/** A deck as a plain page: front and back in two columns. The browser prints it, or saves it as PDF. */
export function PrintScreen({ id }: { id: number }) {
  const { engine, flat, status } = useEngine();
  const deck = flat.find((d) => d.id === id);
  const [rows, setRows] = useState<DeckRowOfCard[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [from, setFrom] = useState(0);
  const [busy, setBusy] = useState(false);
  const back = () => go(deck ? { name: "deck", id } : { name: "decks" });
  useKeys(PRINT_KEYS, { Escape: back });
  // Also for a print from the browser's own menu.
  useEffect(() => {
    window.addEventListener("beforeprint", fitFormulas);
    return () => window.removeEventListener("beforeprint", fitFormulas);
  }, []);

  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.deckRows(id).then((found) => live && setRows(found), (e) => {
      console.error(e);
      if (!live) return;
      setFailed(failedLine(e, "banki couldn't read that deck."));
      setRows([]);
    });
    return () => { live = false; };
  }, [engine, id]);

  // On screen, a formula wider than its column is made smaller, as on paper. Past the smallest size it scrolls, as in
  // Review, so the keyboard must reach it. Larger text or a turned phone can make one wide later.
  useEffect(() => {
    const table = document.querySelector(".bk-sheet-table");
    if (!table) return;
    const reach = () => {
      for (const host of table.querySelectorAll<HTMLElement>(".bk-maths")) {
        const math = host.querySelector("math");
        const room = host.closest(".bk-sheet-table > tbody > tr > td > div")?.clientWidth ?? 0;
        if (math) {
          const wide = fullWidth(math);
          const fit = wide > room && room > 0 ? Math.max(SMALLEST, room / wide) : 1;
          math.style.setProperty("--fit-screen", String(fit));
          if (!host.matches(".bk-maths-block")) host.classList.toggle("bk-maths-wide", wide * fit > room + 1);
        }
        if (host.scrollWidth > host.clientWidth) host.tabIndex = 0;
        else host.removeAttribute("tabindex");
      }
    };
    const sized = new ResizeObserver(reach);
    sized.observe(table);
    void settled().then(reach);
    return () => sized.disconnect();
  }, [rows, from]);

  const print = async () => {
    setBusy(true);
    await settled();
    setBusy(false);
    window.print();
  };

  if (status === "loading" || rows === null) return null;
  const part = rows.slice(from, from + PRINT_AT_ONCE);
  return (
    <main className="bk-page bk-print">
      <div className="bk-print-bar">
        <a className="bk-back" href={href(deck ? { name: "deck", id } : { name: "decks" })}>
          <IconBack />
          <span data-uicheck-user>{deck?.name ?? "Decks"}</span>
        </a>
        {rows.length > 0 && <Button size="sm" autoFocus isDisabled={busy} onPress={() => void print()}>Print</Button>}
      </div>
      <h1 className="bk-h2">{deck?.name ?? "That deck isn't here."}</h1>
      {rows.length === 0 ? (
        deck && <p className="bk-note">{failed ?? "No cards to print."}</p>
      ) : (
        <>
          {rows.length > PRINT_AT_ONCE && (
            <div className="bk-print-parts">
              <p className="bk-note" role="status">Cards {formatCount(from + 1)} to {formatCount(from + part.length)} of {formatCount(rows.length)}. Print one part at a time.</p>
              <Button size="sm" variant="secondary" isDisabled={from === 0} onPress={() => setFrom(from - PRINT_AT_ONCE)}>Previous</Button>
              <Button size="sm" variant="secondary" isDisabled={from + PRINT_AT_ONCE >= rows.length} onPress={() => setFrom(from + PRINT_AT_ONCE)}>Next</Button>
            </div>
          )}
          <table className="bk-sheet-table" data-uicheck-user aria-label={`${cardCount(rows.length)} to print`}>
            <thead>
              <tr><th scope="col">Front</th><th scope="col">Back</th></tr>
            </thead>
            <tbody key={from}>
              {part.map((row, i) => (
                <tr key={i}>
                  {row.occlusion ? (
                    <>
                      {/* A picture card: the box hidden on the left, open on the right. */}
                      <td><CardSides card={{ kind: "occlusion", front: row.front, back: "", occlusion: row.occlusion }} answerShown={false} playable Content={SilentContent} /></td>
                      <td><CardSides card={{ kind: "occlusion", front: "", back: row.back, occlusion: row.occlusion }} answerShown playable Content={SilentContent} /></td>
                    </>
                  ) : (
                    <>
                      <td><CardContent html={row.front} silent /></td>
                      <td><CardContent html={row.back} silent /></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
