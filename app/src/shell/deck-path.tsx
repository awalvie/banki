import { useLayoutEffect, useRef, useState } from "react";

/** The fewest letters of the parents that stay: on two lines, and on one (where the name needs the room). */
const LEAST = { 2: 8, 1: 3 };

/**
 * A deck's full name. The parents are cut only when the path does not fit, and a sub-deck keeps its own name. Two
 * lines at most, or one (`lines`). A screen reader hears the whole path.
 */
export function DeckPath({ text, lines = 2 }: { text: string; lines?: 1 | 2 }) {
  const cut = text.lastIndexOf(" › ");
  const parents = cut < 0 ? "" : text.slice(0, cut);
  const label = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [short, setShort] = useState(false);

  // The room of the row, not of the name: the name is as wide as what it shows.
  useLayoutEffect(() => {
    const row = label.current?.parentElement;
    if (!row || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(() => setWidth(row.clientWidth));
    sizes.observe(row);
    return () => sizes.disconnect();
  }, []);

  useLayoutEffect(() => {
    const box = label.current!;
    const part = first.current;
    if (!part) return;
    const letters = [...parents];
    const show = (n: number) => {
      part.textContent = n < letters.length ? `${letters.slice(0, n).join("").trimEnd()}…` : parents;
    };
    const fits = () => (lines === 1 ? box.scrollWidth <= box.clientWidth : box.scrollHeight <= box.clientHeight + 1);
    show(letters.length);
    // A parent that is this short saves nothing when it is cut.
    const least = LEAST[lines];
    if (letters.length <= least + 1 || fits()) return setShort(false);
    // The most letters that fit, or the fewest when none do.
    let low = least;
    let high = letters.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      show(middle);
      if (fits()) low = middle;
      else high = middle - 1;
    }
    show(low);
    setShort(true);
  }, [text, parents, lines, width]);

  return (
    <>
      <span className={`bk-cmd-label${lines === 1 ? " is-line" : ""}`} aria-hidden={short || undefined} title={short ? text : undefined} ref={label} data-uicheck-user>
        {cut >= 0 && <><span ref={first} /> › </>}
        {cut < 0 ? text : text.slice(cut + 3)}
      </span>
      {short && <span className="bk-sr">{text}</span>}
    </>
  );
}
