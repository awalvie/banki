import { canShow, type Card, type Rating, type Run } from "../../app/src/engine";
import { previewLine } from "../../app/src/shell/card-size";
import { failedLine } from "../../app/src/shell/failed";
import { undoneText, rowFront } from "../../app/src/shell/format";
import { CARD_GONE, FAILED } from "../../app/src/shell/review-text";

// The rules of a review on the phone, with no screen: a finger is not as exact as a key.

/** A press this soon after the card changed is ignored: it is the second tap of a double tap. */
export const GUARD_MS = 400;

export type Toast = (text: string, action?: { label: string; onPress: () => void }) => void;
type Options = {
  /** Runs one engine write and reads the decks again (`change` of the engine context). */
  write: <T>(work: () => Promise<T>) => Promise<T>;
  toast: Toast;
  now?: () => number;
};

export type ReviewState = {
  /** null when the run is over. */
  card: Card | null;
  flipped: boolean;
  /** A new value for each card that comes up, the same card again too. */
  key: string;
  left: number;
  progress: number;
  canUndo: boolean;
  intervals: Record<Rating, number> | null;
};

export function reviewSession(run: Run, { write, toast, now = Date.now }: Options) {
  let flipped = false;
  let busy = false;
  let changedAt = -Infinity;
  const listeners = new Set<() => void>();

  const key = () => `${run.summary().answers}-${run.current()?.id}`;
  const read = (): ReviewState => {
    const left = run.cardsLeft();
    const { answers } = run.summary();
    return {
      card: run.current(),
      flipped,
      key: key(),
      left,
      progress: answers + left === 0 ? 0 : answers / (answers + left),
      canUndo: run.canUndo(),
      intervals: run.intervals(),
    };
  };
  let state = read();
  const emit = () => {
    state = read();
    listeners.forEach((listener) => listener());
  };
  /** The screen changed under the finger. */
  const turn = () => {
    changedAt = now();
    emit();
  };
  const ready = () => !busy && now() - changedAt >= GUARD_MS;

  /** One write at a time. A failure keeps the card and offers the same write again, for as long as that card is up. */
  async function save(failed: string, work: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    const at = key();
    try {
      await work();
    } catch (e) {
      console.error(e);
      toast(failedLine(e, failed), { label: "Try again", onPress: () => void (key() === at && save(failed, work)) });
    } finally {
      busy = false;
      // Also after a failure: the write may have been saved and only the deck list not read again.
      if (key() !== at) turn();
      else emit();
    }
  }

  /** Rate or Skip: on to the next card, question side up. */
  const next = (failed: string, work: () => Promise<void>) =>
    save(failed, () =>
      write(async () => {
        await work();
        // Here, not after `write`: when only the deck list fails to load, the next card must not show its answer.
        flipped = false;
      }),
    );

  /** Read the run again. Another card than before comes up question side up. */
  const reread = (work: () => Promise<void>) =>
    save(FAILED.read, () =>
      write(async () => {
        const at = run.current()?.id;
        await work();
        if (run.current()?.id !== at) flipped = false;
      }),
    );

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    show() {
      const { card } = state;
      // A card banki cannot show has no answer to show and no rating: only Skip works.
      if (!ready() || flipped || !card || !canShow(card)) return;
      flipped = true;
      turn();
    },
    async rate(rating: Rating) {
      const { card } = state;
      if (!ready() || !flipped || !card || !canShow(card)) return;
      await next(FAILED.rate, () => run.rate(rating));
    },
    async skip() {
      if (!ready() || !state.card) return;
      await next(FAILED.skip, () => run.skip());
    },
    async undo() {
      if (!ready() || !run.canUndo()) return;
      await save(FAILED.undo, async () => {
        const undone = await write(() => run.undo());
        if (!undone) return;
        if (!undone.card) return toast(CARD_GONE);
        // As the web: the card comes back with its answer. A card paused since does not come back.
        flipped = run.current()?.id === undone.card.id;
        toast(undoneText(undone.rating, rowFront(undone.card, previewLine(undone.card.front))));
        turn();
      });
    },
    /**
     * Read the card and the next times again: the app came back to the front, maybe on a new study day, or the
     * card was edited. A card that is gone or paused is dropped.
     */
    async refresh() {
      await reread(() => run.refresh());
    },
    /** Undo of a delete or a pause brought a card back: it is up again, question side up. */
    async putBack() {
      await reread(() => run.putBack());
    },
  };
}

export type ReviewSession = ReturnType<typeof reviewSession>;
