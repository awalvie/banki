import { useEffect, useState } from "react";
import { Checkbox, Input, Label, TextField } from "react-aria-components";
import { Button } from "../components/Button";
import { plainMaths, type Replacement, type ReplacePlan } from "../engine";
import { previewText } from "./card-html";
import { useEngine } from "./engine-context";
import { cardCount } from "./format";
import { IconCheck } from "./icons";
import { Sheet } from "./Sheet";
import "./tools.css";
import "./deck.css";

/** The words of the field before and after, cut to the part around the first change. */
export function around(before: string, after: string): [string, string] {
  // Replace works on the source of a formula, so that is what this shows.
  const [a, b] = [previewText(before, Infinity, plainMaths), previewText(after, Infinity, plainMaths)];
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const start = same > 30 ? same - 20 : 0;
  const cut = (text: string) => `${start > 0 ? "…" : ""}${text.slice(start, start + 60)}${text.length > start + 60 ? "…" : ""}`;
  return [cut(a), cut(b)];
}

const lockedLine = (n: number) => (n === 1 ? "1 side banki can't edit has it too. It stays." : `${n} sides banki can't edit have it too. They stay.`);
const emptyLine = (n: number) => (n === 1 ? "1 side would be empty. It stays." : `${n} sides would be empty. They stay.`);

/** Find and replace in the text of the selected cards, with what changes before it does. */
export function ReplaceSheet({ ids, onClose, onReplace }: { ids: number[]; onClose: () => void; onReplace: (replacement: Replacement) => void }) {
  const { engine } = useEngine();
  const [find, setFind] = useState("");
  const [to, setTo] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [plan, setPlan] = useState<{ key: string; plan: ReplacePlan } | null>(null);
  const key = JSON.stringify([find, to, matchCase]);
  // The list of ids is new on each render, and does not change while the sheet is open.
  useEffect(() => {
    if (!engine || find === "") return;
    let live = true;
    const timer = setTimeout(() => {
      engine.previewReplace(ids, { find, to, matchCase }).then((found) => live && setPlan({ key, plan: found }), (e) => console.error(e));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [engine, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // The last answer stays on screen until the next one, but Replace waits for it.
  const shown = find === "" ? null : (plan?.plan ?? null);
  const ready = plan?.key === key && plan.plan.cards > 0;

  return (
    <Sheet isOpen title="Find and replace" onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => {
        e.preventDefault();
        if (ready) onReplace({ find, to, matchCase });
      }}>
        <TextField className="bk-field" value={find} onChange={setFind} autoFocus>
          <Label>Find</Label>
          <Input />
        </TextField>
        <TextField className="bk-field" value={to} onChange={setTo}>
          <Label>Replace with</Label>
          <Input />
        </TextField>
        <Checkbox className="bk-check bk-check-line" isSelected={matchCase} onChange={setMatchCase}>
          {({ isSelected }) => (
            <>
              <span className="bk-check-box">{isSelected && <IconCheck />}</span>
              Match capitals
            </>
          )}
        </Checkbox>
        {shown && shown.first.length > 0 && (
          <ul className="bk-changes" data-uicheck-user>
            {shown.first.map((change) => {
              const [before, after] = around(change.before, change.after);
              return (
                <li key={`${change.cardId}-${change.side}`}>
                  <del>{before}</del>
                  <ins>{after}</ins>
                </li>
              );
            })}
          </ul>
        )}
        <div role="status">
          {shown && <p className="bk-note">{shown.cards === 0 ? "Nothing to change." : `${cardCount(shown.cards)} will change.`}</p>}
          {shown && shown.locked > 0 && <p className="bk-note">{lockedLine(shown.locked)}</p>}
          {shown && shown.empty > 0 && <p className="bk-note">{emptyLine(shown.empty)}</p>}
        </div>
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit" isDisabled={!ready}>Replace</Button>
        </div>
      </form>
    </Sheet>
  );
}
