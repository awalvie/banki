import { useId } from "react";
import type { CoverId } from "./store";

/* One small hand-drawn motif per deck, in the style of the strip (#hand-sm: lighter grain at small size).
   Colours are the --n-* tokens. A cover class on a parent sets the sky. */

/** The sun. At night the same disc is a crescent: a mask cuts it, so the grain stays on the moon. */
export function Sun({ x, y, r = 22, cut, anim = false }: { x: number; y: number; r?: number; cut?: { dx: number; dy: number; r: number }; anim?: boolean }) {
  const id = useId();
  const c = cut ?? { dx: r * 0.7, dy: -r * 0.45, r: r - 2 };
  const cls = anim ? "fl-scene-sun" : undefined;
  const px = (n: number) => `${n}px`;
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="-3000" y="-3000" width="8000" height="8000">
        <rect x="-3000" y="-3000" width="8000" height="8000" fill="white" />
        <circle className={cls} r={c.r} style={{ fill: "black", opacity: "var(--moon-o)", cx: px(x + c.dx), cy: px(y + c.dy) }} />
      </mask>
      <circle className={cls} r={r} mask={`url(#${id})`} style={{ fill: "var(--n-sun)", cx: px(x), cy: px(y) }} />
    </>
  );
}

/** Norsk ord: a fjord and a shore. No cabin (the page band has the one hut). */
function Fjord() {
  return (
    <>
      <Sun x={262} y={64} r={24} />
      <path d="M-20 200V70c20-30 44-56 70-62 22 24 40 56 74 84 30 24 58 50 70 108z" style={{ fill: "var(--n-far)" }} />
      <path d="M520 200V50c-30-8-56 14-82 52-24 34-52 56-88 76-20 10-34 16-40 22z" style={{ fill: "var(--n-near)" }} />
      <path d="M-20 172c200-6 380-6 540 4v40H-20z" style={{ fill: "var(--n-water)" }} />
      <path d="M-20 160c40-8 90-6 118 10 14 8 24 20 28 36H-20z" style={{ fill: "var(--n-land)" }} />
    </>
  );
}

/** World capitals: rooftops on the hill, a lighthouse on the shore. */
function Globe() {
  const house = (x: number, w: number, h: number, roof: number, key: number) => (
    <g key={key}>
      <rect x={x} y={186 - h} width={w} height={h} style={{ fill: key % 2 ? "var(--n-win)" : "var(--n-land)" }} />
      <path d={`M${x - 6} ${186 - h}l${w / 2 + 6} -${roof} ${w / 2 + 6} ${roof}z`} style={{ fill: key % 2 ? "var(--n-cabin)" : "var(--n-roof)" }} />
      <rect x={x + w / 2 - 5} y={186 - h + 12} width="10" height="12" rx="3" style={{ fill: "var(--n-roof)" }} opacity=".75" />
    </g>
  );
  return (
    <>
      <Sun x={400} y={52} r={20} />
      <path d="M-20 160C60 120 130 110 200 126c70 16 120 8 190-6 50-10 100-6 150 14v76H-20z" style={{ fill: "var(--n-far)" }} />
      {house(220, 44, 40, 24, 1)}
      {house(272, 36, 56, 22, 2)}
      {house(316, 52, 34, 26, 3)}
      {house(376, 40, 48, 20, 4)}
      {house(424, 44, 36, 24, 5)}
      <path d="M-20 186c200-10 380-10 540 0v34H-20z" style={{ fill: "var(--n-water)" }} />
      <path d="M-20 176c70-14 150-12 190 6 16 8 22 18 26 38H-20z" style={{ fill: "var(--n-land)" }} />
      <path d="M92 176l8-62h20l8 62z" style={{ fill: "var(--n-win)" }} />
      <path d="M95 150h30l3 14H92z" style={{ fill: "var(--n-cabin)" }} />
      <path d="M100 114l10-16 10 16z" style={{ fill: "var(--n-cabin)" }} />
      <rect x="104" y="124" width="12" height="10" rx="3" style={{ fill: "var(--n-roof)" }} />
    </>
  );
}

/** Go stdlib: a small stack of crates and a kettle. */
function Crates() {
  const crate = (x: number, y: number, w: number, h: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} rx="6" style={{ fill: "var(--n-cabin)" }} />
      <path d={`M${x + 6} ${y + 6}L${x + w - 6} ${y + h - 6}M${x + w - 6} ${y + 6}L${x + 6} ${y + h - 6}`} fill="none" strokeWidth="5" strokeLinecap="round" style={{ stroke: "var(--n-roof)" }} opacity=".7" />
      <rect x={x} y={y} width={w} height={h} rx="6" fill="none" strokeWidth="6" style={{ stroke: "var(--n-roof)" }} />
    </g>
  );
  return (
    <>
      <Sun x={96} y={54} />
      <path d="M-20 140C60 110 140 104 220 122c90 20 160 10 300-14v100H-20z" style={{ fill: "var(--n-far)" }} />
      <path d="M-20 178c200-10 380-10 540 0v50H-20z" style={{ fill: "var(--n-water)" }} />
      <path d="M-20 172c200-8 380-8 540 0v10H-20z" style={{ fill: "var(--n-land)" }} />
      {crate(150, 128, 56, 48)}
      {crate(210, 128, 56, 48)}
      {crate(180, 80, 56, 48)}
      <g transform="translate(330 0)">
        <ellipse cx="50" cy="132" rx="46" ry="42" strokeWidth="5" style={{ fill: "var(--n-near)", stroke: "var(--n-dot)" }} />
        <path d="M92 124c18-4 24-20 36-26" fill="none" strokeWidth="9" strokeLinecap="round" style={{ stroke: "var(--n-near)" }} />
        <path d="M18 98c16-34 48-34 64 0" fill="none" strokeWidth="6" strokeLinecap="round" style={{ stroke: "var(--n-roof)" }} />
        <rect x="36" y="86" width="28" height="10" rx="5" style={{ fill: "var(--n-roof)" }} />
        <ellipse cx="36" cy="116" rx="9" ry="14" style={{ fill: "var(--n-sky)" }} opacity=".45" />
      </g>
    </>
  );
}

export function Motif({ cover }: { cover: CoverId }) {
  return (
    <svg className="fl-motif" viewBox="0 0 500 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand-sm)">
        <rect x="-40" y="-40" width="580" height="280" style={{ fill: "var(--n-sky)" }} />
        {cover === "sun" ? <Fjord /> : cover === "mist" ? <Globe /> : <Crates />}
      </g>
    </svg>
  );
}
