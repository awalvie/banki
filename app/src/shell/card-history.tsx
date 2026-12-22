import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import type { Card, HistoryEntry } from "../engine";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { dayText, entryText, FIRST, startedText } from "./history-words";
import "./card-history.css";
import { START_AGAIN_FAILED } from "./card-actions";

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
      toast(startedText(done.count), done.count > 0 ? {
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
