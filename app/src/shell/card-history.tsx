import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import type { Card, HistoryEntry, NextStep } from "../engine";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { cardCount, RATING_LABEL } from "./format";
import "./card-history.css";

/** The newest entries that show before "Show all". */
const FIRST = 5;

export const START_AGAIN_FAILED = "banki couldn't start the card again.";

/** The toast after Start again, for `count` cards that changed. */
export const startAgainText = (count: number) => (count === 0 ? "Those cards are new already." : `${cardCount(count)} ${count === 1 ? "starts" : "start"} again.`);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const stepText = (next: NextStep) => {
  if ("days" in next) return plural(next.days, "day");
  const minutes = Math.max(1, Math.round(next.minutes));
  return minutes < 60 ? `${minutes} min` : plural(Math.round(minutes / 60), "hour");
};

const entryText = (entry: HistoryEntry) => {
  if (entry.what === "restarted") return "Started again";
  if (entry.what === "byHand") return "Due date set by hand";
  return `${RATING_LABEL[entry.rating]}${entry.next ? `, next in ${stepText(entry.next)}` : ""}`;
};

/** `18 Dec`, with the year when it is not this one. */
const dayText = (at: number, now: number) => {
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear();
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }) });
};

/** The History button of the card editor, closed at first. A card with no history has none. */
export function CardHistory({ cardId }: { cardId: number }) {
  const { engine, changes } = useEngine();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.cardHistory(cardId).then((found) => live && setEntries(found), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, cardId, changes]);
  if (entries.length === 0) return null;
  const now = Date.now();
  return (
    <>
      <RACButton className="bk-textaction" aria-expanded={open} onPress={() => setOpen(!open)}>History</RACButton>
      {open && (
        <div className="bk-history">
          <ul aria-label="History" data-uicheck-user>
            {(all ? entries : entries.slice(0, FIRST)).map((entry, i) => (
              <li key={i}>
                <span className="bk-history-day">{dayText(entry.at, now)}</span>
                <span>{entryText(entry)}</span>
              </li>
            ))}
          </ul>
          {!all && entries.length > FIRST && <RACButton className="bk-textaction" onPress={() => setAll(true)}>Show all {entries.length}</RACButton>}
        </div>
      )}
    </>
  );
}

/**
 * Start this card again, with a toast that can take it back. `after` runs once the card is changed.
 * It keeps its own `isNew`, because the card it was given may be an older copy (a review run's).
 */
export function useStartAgain(card: Card | undefined, after: () => void) {
  const { change } = useEngine();
  const [isNew, setNew] = useState(card?.state === "new");
  const [busy, setBusy] = useState(false);
  const failed = (e: unknown) => {
    console.error(e);
    toast.error(failedLine(e, START_AGAIN_FAILED));
  };
  const start = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const done = await change((e) => e.startAgain([card.id]));
      setNew(true);
      toast(done.count > 0 ? "Card starts again." : "That card is new already.", done.count > 0 ? {
        action: { label: "Undo", onClick: () => void change(() => done.undo()).then(() => setNew(false), failed) },
      } : undefined);
      after();
    } catch (e) {
      failed(e);
    }
    setBusy(false);
  };
  return { isNew, busy, start };
}

export function StartAgainButton({ isNew, busy, start }: ReturnType<typeof useStartAgain>) {
  return isNew ? null : <RACButton className="bk-textaction" isDisabled={busy} onPress={() => void start()}>Start this card again</RACButton>;
}
