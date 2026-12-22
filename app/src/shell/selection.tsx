import { useEffect, useMemo, useState } from "react";
import { Button as RACButton, Checkbox, type Selection } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import type { CardFilter, Replacement } from "../engine";
import { START_AGAIN_FAILED, startAgainText } from "./card-history";
import { deleteAction, moveAction, pauseAction, type CardAction } from "./card-actions";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { cardCount, formatCount } from "./format";
import { IconCheck, IconClose } from "./icons";
import { starredText, STAR_FAILED, taggedText, TAGS_FAILED } from "./organise-words";
import { ReplaceSheet } from "./replace-sheet";

const NONE: ReadonlySet<number> = new Set();

/**
 * The selected cards of the deck page. It holds only cards that the search and the filter match: a new search
 * or filter starts with nothing selected. `after` runs when an action is done with the selection.
 */
export function useSelection(deckId: number, query: string, filter: CardFilter, after: () => void) {
  const { engine, flat, change, changes } = useEngine();
  const key = `${deckId}|${query}|${JSON.stringify(filter)}`;
  const [state, setState] = useState<{ key: string; ids: ReadonlySet<number> }>({ key, ids: NONE });
  const ids = state.key === key ? state.ids : NONE;
  const set = (next: ReadonlySet<number>) => setState({ key, ids: next });
  const clear = () => set(NONE);
  const [pausedIds, setPausedIds] = useState<ReadonlySet<number>>(NONE);
  const [starredIds, setStarredIds] = useState<ReadonlySet<number>>(NONE);
  const [busy, setBusy] = useState(false);
  const active = ids.size > 0;

  /** Every card that the search and the filter match, not only the ones on screen. */
  const selectAll = async () => {
    if (!engine) return;
    try {
      set(new Set(await engine.cardIds(deckId, query, filter)));
    } catch (e) {
      console.error(e);
    }
  };

  // After a write, a card that is gone or left the deck is not selected. The paused and starred ones say what the Pause and Star buttons do.
  useEffect(() => {
    if (!engine || !active) return;
    let live = true;
    Promise.all([engine.cardIds(deckId, query, filter), engine.cardIds(deckId, query, { paused: true }), engine.cardIds(deckId, query, { starred: true })]).then(([all, paused, starred]) => {
      if (!live) return;
      setPausedIds(new Set(paused));
      setStarredIds(new Set(starred));
      const here = new Set(all);
      setState((s) => ([...s.ids].every((id) => here.has(id)) ? s : { key: s.key, ids: new Set([...s.ids].filter((id) => here.has(id))) }));
    }, (e) => console.error(e));
    return () => { live = false; };
    // `filter` is in `key`.
  }, [engine, key, active, changes]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPaused = useMemo(() => active && [...ids].every((id) => pausedIds.has(id)), [active, ids, pausedIds]);

  const allStarred = useMemo(() => active && [...ids].every((id) => starredIds.has(id)), [active, ids, starredIds]);

  /** One write on the selected cards, then a toast with Undo, and nothing is selected. */
  const act = async ({ run, failed, undoFailed }: CardAction) => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const { text, undo } = await run([...ids]);
      clear();
      toast(text, undo && {
        action: {
          label: "Undo",
          onClick: () => void undo().catch((e) => {
            console.error(e);
            toast.error(failedLine(e, undoFailed));
          }),
        },
      });
      after();
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, failed));
    }
    setBusy(false);
  };

  const move = (to: number) => act(moveAction(change, flat, to));
  const pause = () => act(pauseAction(change, !allPaused));

  const star = () => {
    const to = !allStarred;
    return act({
      async run(cards) {
        const done = await change((e) => e.setStarred(cards, to));
        return { text: starredText(done.ids.length, to), undo: done.ids.length > 0 ? () => change(() => done.undo()) : undefined };
      },
      failed: STAR_FAILED,
      undoFailed: STAR_FAILED,
    });
  };

  const tag = (tags: { add?: string[]; remove?: string[] }) =>
    act({
      async run(cards) {
        const done = await change((e) => e.changeTags(cards, tags));
        return { text: taggedText(done.count, !!tags.add), undo: done.count > 0 ? () => change(() => done.undo()) : undefined };
      },
      failed: TAGS_FAILED,
      undoFailed: TAGS_FAILED,
    });

  const restart = () =>
    act({
      async run(cards) {
        const done = await change((e) => e.startAgain(cards));
        return { text: startAgainText(done.count), undo: done.count > 0 ? () => change(() => done.undo()) : undefined };
      },
      failed: START_AGAIN_FAILED,
      undoFailed: "banki couldn't put the cards back.",
    });

  const remove = () => act(deleteAction(change));

  const replace = (replacement: Replacement) =>
    act({
      async run(cards) {
        const done = await change((e) => e.replaceText(cards, replacement));
        return { text: `Changed ${cardCount(done.cards)}.`, undo: () => change(() => done.undo()) };
      },
      failed: "banki couldn't change the cards.",
      undoFailed: "banki couldn't change the cards back.",
    });

  return {
    ids,
    active,
    busy,
    allPaused,
    allStarred,
    clear,
    selectAll,
    /** What a list says after a click or a key. */
    onChange: (keys: Selection) => (keys === "all" ? void selectAll() : set(new Set([...keys].map(Number)))),
    move,
    pause,
    restart,
    star,
    tag,
    remove,
    replace,
  };
}

export type CardSelection = ReturnType<typeof useSelection>;

/** The one quiet bar for the selected cards. It takes the place of the search row, at the same height. */
export function SelectionBar({ selection, total, onMove, onTags }: { selection: CardSelection; total: number; onMove: () => void; onTags: () => void }) {
  const { ids, busy, allPaused, allStarred } = selection;
  const [replacing, setReplacing] = useState(false);
  return (
    <div className="bk-selbar" role="toolbar" aria-label="Selected cards">
      <div className="bk-selbar-count">
        <RACButton className="bk-search-clear" aria-label="Clear selection" onPress={selection.clear}><IconClose /></RACButton>
        <span className="bk-selbar-n" role="status">{formatCount(ids.size)} selected</span>
        {ids.size < total && <RACButton className="bk-textaction" onPress={() => void selection.selectAll()}>Select all {formatCount(total)}</RACButton>}
      </div>
      <div className="bk-selbar-actions">
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={() => void selection.star()}>{allStarred ? "Unstar" : "Star"}</Button>
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={onTags}>Tags</Button>
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={onMove}>Move</Button>
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={() => void selection.pause()}>{allPaused ? "Unpause" : "Pause"}</Button>
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={() => void selection.restart()}>Start again</Button>
        <Button size="sm" variant="quiet" isDisabled={busy} onPress={() => setReplacing(true)}>Replace</Button>
        <Button className="bk-delete" size="sm" variant="quiet" isDisabled={busy} onPress={() => void selection.remove()}>Delete</Button>
      </div>
      {replacing && <ReplaceSheet ids={[...ids]} onClose={() => setReplacing(false)} onReplace={(r) => { setReplacing(false); void selection.replace(r); }} />}
    </div>
  );
}

/** The checkbox of a card row, or of the whole list. */
export function SelectBox({ label }: { label?: string }) {
  return (
    <Checkbox slot="selection" className="bk-check" aria-label={label}>
      {({ isSelected, isIndeterminate }) => (
        <span className="bk-check-box" aria-hidden="true">{isIndeterminate ? <span className="bk-check-some" /> : isSelected && <IconCheck />}</span>
      )}
    </Checkbox>
  );
}
