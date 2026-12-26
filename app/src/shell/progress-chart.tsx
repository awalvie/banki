import { useState, type KeyboardEvent, type PointerEvent } from "react";

/** The px of the lowest bar that is not zero: one card must show over the base line. */
const LOWEST = 8;
/** The px of the tallest bar, and the room under it for the base line and the mark. */
const HEIGHT = 86;
const BELOW = 8;
/** With this many bars or fewer, each has its number over it and its weekday under it. */
export const FEW_BARS = 10;
/** The room over the tallest bar for its number. */
export const ABOVE = 20;

/** One bar: `name` says which day, `text` how much. `short` and `top` are the words under and over it, when there is room. */
export type Bar = { value: number; name: string; text: string; short: string; top: string };

/**
 * A row of bars. A few bars say it all themselves: the number over each and the day under it. More bars are one tab stop: a pointer, a finger or the arrow keys pick a bar, and the line over the chart says it.
 * A screen reader gets the same from the slider, and the whole list from the table.
 */
export function Bars({ label, unit, bars, start }: { label: string; /** The head of the table's numbers. */ unit: string; bars: Bar[]; /** The bar picked at first. */ start: number }) {
  const [picked, setPicked] = useState(start);
  const at = Math.min(picked, bars.length - 1);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const step = 100 / bars.length;
  const few = bars.length <= FEW_BARS;
  const base = HEIGHT + (few ? ABOVE : 0);
  const read = `${bars[at].name} · ${bars[at].text}`;

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setPicked(Math.max(0, Math.min(bars.length - 1, Math.floor(((e.clientX - box.left) / box.width) * bars.length))));
  };
  const keys = (e: KeyboardEvent) => {
    const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: bars.length - 1 }[e.key];
    if (next === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    setPicked(Math.max(0, Math.min(bars.length - 1, next)));
  };

  return (
    <div className="bk-chart">
      {!few && <p className="bk-chart-read" aria-hidden="true">{read}</p>}
      <div
        className="bk-bars"
        {...(!few && {
          role: "slider", tabIndex: 0, "aria-label": label, "aria-valuemin": 1, "aria-valuemax": bars.length, "aria-valuenow": at + 1, "aria-valuetext": read,
          onPointerDown: point, onPointerMove: point, onKeyDown: keys,
        })}
      >
        {/* SVG, so it takes the width it gets. The numbers across are percent, the numbers down are px. */}
        <svg width="100%" height={base + BELOW} aria-hidden="true">
          {bars.map((b, i) => {
            const x = `${i * step}%`;
            const width = `${step * 0.82}%`;
            const height = b.value > 0 ? Math.max(LOWEST, (b.value / max) * HEIGHT) : 0;
            return (
              <g key={i} className={!few && i === at ? "is-picked" : undefined}>
                {height > 0 && <rect className="bk-col-fill" x={x} y={base - height} width={width} height={height} rx="2" />}
                {few && <text className="bk-col-top" x={`${(i + 0.41) * step}%`} y={base - height - 6} textAnchor="middle">{b.top}</text>}
                {/* Each day has a mark on the base line, so a day with nothing is a day, not a hole. */}
                <rect className="bk-col-base" x={x} y={base} width={width} height="2" />
                {!few && i === at && <rect className="bk-col-mark" x={x} y={base + 4} width={width} height="4" rx="2" />}
              </g>
            );
          })}
        </svg>
      </div>
      {few ? (
        <p className="bk-chart-days" aria-hidden="true">{bars.map((b, i) => <span key={i} className={b.name === "Today" ? "is-today" : undefined}>{b.short}</span>)}</p>
      ) : (
        <p className="bk-chart-ends" aria-hidden="true"><span>{bars[0].name}</span><span>{bars.at(-1)!.name}</span></p>
      )}
      <div className="bk-sr">
        <table>
          <caption>{label}</caption>
          <thead><tr><th scope="col">Day</th><th scope="col">{unit}</th></tr></thead>
          <tbody>
            {bars.map((b, i) => <tr key={i}><th scope="row">{b.name}</th><td>{b.text}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
