import { useId, type ReactNode } from "react";
import type { CoverId } from "../engine";

/* Drawn landscape for the top of a page: sky, hills, water, a small cabin. */

/** The sun. At night the same disc is a crescent: a mask cuts it, so the grain stays on the moon. */
function Sun({ x, y, r, cut }: { x: number; y: number; r: number; cut: { dx: number; dy: number; r: number } }) {
  const id = useId();
  const px = (n: number) => `${n}px`;
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="-3000" y="-3000" width="8000" height="8000">
        <rect x="-3000" y="-3000" width="8000" height="8000" fill="white" />
        <circle r={cut.r} style={{ fill: "black", opacity: "var(--moon-o)", cx: px(x + cut.dx), cy: px(y + cut.dy) }} />
      </mask>
      <circle r={r} mask={`url(#${id})`} style={{ fill: "var(--n-sun)", cx: px(x), cy: px(y) }} />
    </>
  );
}

/** Wide drawn band for the top of a page. A cover class on a parent sets the sky. */
function Landscape() {
  return (
    <svg className="bk-band-art" viewBox="0 -180 1600 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand)">
        <Sun x={1240} y={190} r={44} cut={{ dx: 28, dy: -16, r: 42 }} />
        <g transform="translate(0 28)">
          <path d="M-100 250C100 190 220 150 340 150c90 0 150 50 240 80 140 46 260 6 380-46 70-30 130-24 190 22 90 70 200 60 340 30l210-30v150H-100z" style={{ fill: "var(--n-far)" }} />
          <path d="M700 340c140-100 260-140 360-140 80 0 140 36 220 58 110 28 220 14 330-14v100H700z" style={{ fill: "var(--n-near)" }} />
          <path d="M-100 284c420-14 1000-10 1800 6v60H-100z" style={{ fill: "var(--n-water)" }} />
          <path d="M-100 276c110-26 250-26 340 0 50 14 70 36 90 70H-100z" style={{ fill: "var(--n-land)" }} />
          <g transform="translate(760 -2)">
            <path d="M130 282l2-42 36-28 36 28 2 42z" style={{ fill: "var(--n-cabin)" }} />
            <path d="M118 242l50-42 50 42" fill="none" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--n-roof)" }} />
            <rect x="158" y="246" width="22" height="20" rx="5" style={{ fill: "var(--n-win)" }} />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** Page head on the band. The title sits on the drawing. */
export function Band({ cover, tall = false, children }: { cover: CoverId; tall?: boolean; children: ReactNode }) {
  return (
    <header className={`bk-band cover-${cover}${tall ? " is-tall" : ""}`}>
      <Landscape />
      <div className="bk-band-in">{children}</div>
    </header>
  );
}
