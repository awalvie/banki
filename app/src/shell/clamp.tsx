import { useLayoutEffect, useRef, useState } from "react";

/**
 * A long deck name in a centred heading, on two lines at most (`--lines` in a style sheet changes that). CSS line-clamp adds its "…" after the line is centred,
 * so that line stands off centre. Here the cut is in the text. A screen reader hears the whole name.
 */
export function Clamp({ text }: { text: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [cut, setCut] = useState(false);

  // The window turns, or the text size changes.
  useLayoutEffect(() => {
    const parent = box.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(() => setWidth(parent.clientWidth + parseFloat(getComputedStyle(parent).fontSize)));
    sizes.observe(parent);
    return () => sizes.disconnect();
  }, []);

  useLayoutEffect(() => {
    const seen = box.current;
    if (!seen) return;
    const letters = [...text];
    const show = (n: number) => {
      seen.textContent = n < letters.length ? `${letters.slice(0, n).join("").trimEnd()}…` : text;
      setCut(n < letters.length);
    };
    const style = getComputedStyle(seen);
    const lines = Number(style.getPropertyValue("--lines")) || 2;
    // The letters of n lines stand less than n and a half lines high.
    const fits = () => seen.getBoundingClientRect().height <= (lines + 0.5) * parseFloat(style.lineHeight);
    show(letters.length);
    if (fits()) return;
    // The most letters that fit.
    let low = 1;
    let high = letters.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      show(middle);
      if (fits()) low = middle;
      else high = middle - 1;
    }
    show(low);
  }, [text, width]);

  return (
    <>
      <span className="bk-name" aria-hidden={cut || undefined} title={text} ref={box} />
      {cut && <span className="bk-sr">{text}</span>}
    </>
  );
}
