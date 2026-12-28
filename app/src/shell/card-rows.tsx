import { useState, type ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { formatCount } from "./format";
import "./card-rows.css";

const FIRST = 5;
const MORE = 100;

export type CardRow = { front: ReactNode; back: ReactNode };

/** Cards to check before they come in: the first few, then more when you ask. `total` counts the ones past the end of `rows` too. */
export function CardRows({ label, head, rows, total = rows.length }: { label: string; head: ReactNode; rows: CardRow[]; total?: number }) {
  const [shown, setShown] = useState(FIRST);
  const left = total - Math.min(shown, rows.length);
  return (
    <section className="bk-rows" aria-label={label}>
      <div className="bk-rows-head">{head}</div>
      <ul data-uicheck-user>
        {rows.slice(0, shown).map((row, i) => (
          <li key={i}>
            <div className="bk-rows-front">{row.front}</div>
            <div className="bk-rows-back">{row.back}</div>
          </li>
        ))}
      </ul>
      {left > 0 && (shown < rows.length
        ? <RACButton className="bk-textaction bk-rows-more" onPress={() => setShown(shown + MORE)}>{formatCount(left)} more</RACButton>
        : <p className="bk-note">and {formatCount(left)} more</p>)}
    </section>
  );
}
