import { useState, type ReactNode } from "react";
import { View } from "react-native";
import type { Card } from "../../app/src/engine";
import { failedLine } from "../../app/src/shell/failed";
import { START_AGAIN_FAILED } from "../../app/src/shell/card-actions";
import { startedText } from "../../app/src/shell/history-words";
import { starredText, STAR_FAILED } from "../../app/src/shell/organise-words";
import { CardHistory } from "./card-history";
import { useEngine } from "./engine-context";
import { TextAction } from "./field";
import { useTheme } from "./theme";
import { useToast } from "./toast";

// The actions of a card in its editor (app/src/shell/editor.tsx): star, pause, history, start again and delete.

/** A toast with Undo for a write. `back` runs after the Undo. */
export function useOffer() {
  const { change } = useEngine();
  const toast = useToast();
  return (text: string, undo: () => Promise<unknown>, line: string, back?: () => void) =>
    toast(text, {
      label: "Undo",
      onPress: () =>
        void change(() => undo()).then(back, (e) => {
          console.error(e);
          toast(failedLine(e, line));
        }),
    });
}

/** Star or unstar a card, with a toast that can take it back. `after` runs after the change and after its Undo. */
export function useStar(after: () => unknown) {
  const { change } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  return async (cardId: number, starred: boolean) => {
    try {
      const done = await change((e) => e.setStarred([cardId], starred));
      await after();
      if (done.ids.length > 0) offer(starredText(done.ids.length, starred), done.undo, STAR_FAILED, () => void after());
    } catch (e) {
      console.error(e);
      toast(failedLine(e, STAR_FAILED));
    }
  };
}

/** Pause card / Unpause card, with a toast that can take it back. `after` runs once the card is changed. */
export function usePause(card: Card | undefined, after: () => void, onRestored?: () => void) {
  const { change } = useEngine();
  const toast = useToast();
  const [paused, setPaused] = useState(card?.paused ?? false);
  const [busy, setBusy] = useState(false);
  const set = async (to: boolean) => {
    await change((e) => e.setPaused([card!.id], to));
    setPaused(to);
  };
  const failed = (to: boolean) => (e: unknown) => {
    console.error(e);
    toast(failedLine(e, `banki couldn't ${to ? "pause" : "unpause"} the card.`));
  };
  const toggle = async () => {
    if (!card || busy) return;
    const to = !paused;
    setBusy(true);
    try {
      await set(to);
      toast(to ? "Card paused." : "Card unpaused.", { label: "Undo", onPress: () => void set(!to).then(() => !to || onRestored?.()).catch(failed(!to)) });
      after();
    } catch (e) {
      failed(to)(e);
    }
    setBusy(false);
  };
  return { paused, busy, toggle: () => void toggle() };
}

/** Start this card again, with a toast that can take it back. `after` runs once the card is changed. */
export function useStartAgain(card: Card | undefined, after: () => void, onRestored?: () => void) {
  const { change } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  const [isNew, setNew] = useState(card?.state === "new");
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const done = await change((e) => e.startAgain([card.id]));
      setNew(true);
      const back = () => {
        setNew(false);
        onRestored?.();
      };
      if (done.count > 0) offer(startedText(done.count), done.undo, START_AGAIN_FAILED, back);
      else toast(startedText(done.count));
      after();
    } catch (e) {
      console.error(e);
      toast(failedLine(e, START_AGAIN_FAILED));
    }
    setBusy(false);
  };
  return { isNew, busy, start: () => void start() };
}

/** Delete card, with a toast that brings it back. */
export function useDelete(card: Card | undefined, onClose: () => void, onRestored?: () => void) {
  const { change } = useEngine();
  const toast = useToast();
  const offer = useOffer();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const deleted = await change((e) => e.deleteCard(card.id));
      onClose();
      offer("Card deleted.", deleted.undo, "banki couldn't bring the card back.", onRestored);
    } catch (e) {
      console.error(e);
      toast(failedLine(e, "banki couldn't delete the card."));
      setBusy(false);
    }
  };
  return { busy, remove: () => void remove() };
}

/** The quiet actions of a card, set apart under a line. */
export function More({ children }: { children: ReactNode }) {
  const { c, s } = useTheme();
  return <View style={{ alignItems: "flex-start", paddingTop: s.space2, borderTopWidth: 1, borderColor: c.line }}>{children}</View>;
}

/** Star, pause, history and start again, and Delete card when it is given. */
export function CardActions({ card, pause, restart, remove, onStarred }: {
  card: Card;
  pause: ReturnType<typeof usePause>;
  restart: ReturnType<typeof useStartAgain>;
  remove?: ReturnType<typeof useDelete>;
  onStarred?: () => void;
}) {
  const { engine } = useEngine();
  // The card may be an older copy (a review run's), so the star keeps its own value.
  const [starred, setStarred] = useState(card.starred);
  const star = useStar(async () => {
    const now = await engine!.getCard(card.id);
    if (now) setStarred(now.starred);
    onStarred?.();
  });
  return (
    <More>
      <TextAction label={starred ? "Unstar card" : "Star card"} onPress={() => void star(card.id, !starred)} />
      <TextAction label={pause.paused ? "Unpause card" : "Pause card"} disabled={pause.busy} onPress={pause.toggle} />
      <CardHistory cardId={card.id} />
      {!restart.isNew && <TextAction label="Start this card again" disabled={restart.busy} onPress={restart.start} />}
      {remove && <TextAction danger label="Delete card" disabled={remove.busy} onPress={remove.remove} />}
    </More>
  );
}
