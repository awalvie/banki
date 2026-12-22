import type { ReactNode } from "react";
import type { CoverId } from "../engine";
import { Strip, StripShore } from "./Drawings";
import { Sun } from "./Sun";
import "./Stage.css";

/*
 * The stage for Review and Done. On wide windows the deck's drawing fills the window behind the panel,
 * and the sun walks a dotted path across it. On phones the panel keeps a strip with the same sun and path.
 */

// The sun's path across the scene (a 1600x800 box). `t` runs 0 to 1. It starts and ends above both hills and arcs clear of the panel.
const sceneAt = (t: number): [number, number] => [320 + 960 * t, 440 - 376 * (1 - Math.abs(2 * t - 1) ** 4)];

// Where each point is along the path, as a share of its length. Used to space the dots evenly.
const LENGTH_AT = (() => {
  const steps = 600;
  const along = [0];
  for (let i = 1; i <= steps; i++) {
    const [ax, ay] = sceneAt((i - 1) / steps);
    const [bx, by] = sceneAt(i / steps);
    along.push(along[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  return along.map((l) => l / along[steps]);
})();

/** The point a share `u` of the way along the path, by length. */
const evenAt = (u: number): [number, number] => {
  let i = 1;
  while (i < LENGTH_AT.length - 1 && LENGTH_AT[i] < u) i++;
  const k = (u - LENGTH_AT[i - 1]) / (LENGTH_AT[i] - LENGTH_AT[i - 1] || 1);
  return sceneAt((i - 1 + Math.min(1, Math.max(0, k))) / (LENGTH_AT.length - 1));
};

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const SCENE_DOTS = Array.from({ length: 15 }, (_, i) => evenAt(i / 14));

/** A path dot under the sun is out of sight by day. The crescent would let it show, so at night it is not drawn. */
const dotOpacity = (base: number, covered: boolean) => (covered ? `calc(${base} * (1 - var(--orb-moon)))` : base);

/** The wide-window scene. `sunDown` lets the sun go down behind the hills. */
function Scene({ progress, sunDown }: { progress: number; sunDown: boolean }) {
  const [x, y] = evenAt(clamp(progress));
  const done = clamp(progress) * (SCENE_DOTS.length - 1) + 0.001;
  const sunY = sunDown ? y + 140 : y;
  return (
    <svg className="bk-scene" viewBox="0 0 1600 800" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand)">
        <rect x="-100" y="-100" width="1800" height="1000" style={{ fill: "var(--n-sky)" }} />
        <g style={{ fill: "var(--n-dot)" }}>
          {SCENE_DOTS.map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={i <= done ? 9 : 7} style={{ opacity: dotOpacity(i <= done ? 0.95 : 0.3, Math.hypot(cx - x, cy - sunY) < 55) }} />
          ))}
        </g>
        <Sun x={x} y={sunY} r={46} cut={{ dx: 30, dy: -18, r: 44 }} className="bk-scene-sun" />
        <g transform="scale(1.3333 1)">
          <path d="M-90 640C100 560 200 500 300 498c70-2 120 50 190 82 120 56 240 14 340-52 60-40 110-30 160 20 80 80 180 70 290 48v300H-90z" style={{ fill: "var(--n-far)" }} />
          <path d="M520 860c120-130 220-180 300-180 60 0 110 40 180 66 90 34 180 20 260-4v140z" style={{ fill: "var(--n-near)" }} />
          <path d="M-90 700c340-14 880-10 1400 4v140H-90z" style={{ fill: "var(--n-water)" }} />
        </g>
      </g>
    </svg>
  );
}

/** The house and its shore. It keeps to the left edge, so a narrow frame never cuts the house in half. */
function Shore() {
  return (
    <svg className="bk-scene" viewBox="0 0 1600 800" preserveAspectRatio="xMinYMax slice" aria-hidden="true" focusable="false">
      <g filter="url(#hand)">
        <g transform="scale(1.3333 1)">
          <path d="M-90 712c90-30 220-30 300 0 40 14 60 40 76 100H-90z" style={{ fill: "var(--n-land)" }} />
        </g>
        <g transform="translate(70 0)">
          <path d="M130 722l2-52 40-32 40 32 2 52z" style={{ fill: "var(--n-cabin)" }} />
          <path d="M116 672l56-48 56 48" fill="none" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--n-roof)" }} />
          <rect x="160" y="676" width="26" height="24" rx="5" style={{ fill: "var(--n-win)" }} />
        </g>
      </g>
    </svg>
  );
}

// The sun's path on the phone strip (a 600x120 box). It starts right of the house and ends above the water.
const STRIP_PATH: [number, number][] = Array.from({ length: 9 }, (_, i) => {
  const x = 130 + 42.5 * i;
  const u = (x - 300) / 170;
  return [x, 34 + 32 * u * u];
});

const stripAt = (t: number): [number, number] => {
  const f = clamp(t) * (STRIP_PATH.length - 1);
  const i = Math.min(STRIP_PATH.length - 2, Math.floor(f));
  const k = f - i;
  const [ax, ay] = STRIP_PATH[i];
  const [bx, by] = STRIP_PATH[i + 1];
  return [ax + (bx - ax) * k, ay + (by - ay) * k];
};

/** The phone strip: the deck's drawing with the sun on its path. */
function SunStrip({ progress, sunDown }: { progress: number; sunDown: boolean }) {
  const [x, y] = stripAt(progress);
  const done = clamp(progress) * (STRIP_PATH.length - 1) + 0.001;
  return (
    <div className="bk-strip">
      <div className="bk-strip-box">
        <Strip />
        <StripShore />
        <svg className="bk-strip-dots" viewBox="0 0 600 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
          <g filter="url(#hand-sm)" style={{ fill: "var(--n-dot)" }}>
            {STRIP_PATH.map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r={i <= done ? 6 : 4.5} style={{ opacity: dotOpacity(i <= done ? 0.95 : 0.55, !sunDown && Math.hypot(cx - x, cy - y) < 30) }} />
            ))}
          </g>
        </svg>
        <div className={`bk-strip-sun${sunDown ? " is-down" : ""}`} style={{ left: `${(x / 600) * 100}%`, top: `${(y / 120) * 100}%` }}>
          <svg className="bk-orb" aria-hidden="true">
            <use href="#i-sun" style={{ opacity: "var(--orb-sun)" }} />
            <use href="#i-moon" style={{ opacity: "var(--orb-moon)" }} />
          </svg>
        </div>
      </div>
    </div>
  );
}

/**
 * One sand panel on the deck's scene. `progress` (0 to 1) is how far the sun has walked; `sunDown` sets it.
 * This is the one landscape for screens that sit on a deck's scene (Review, Done, the import result).
 * `scene` tells the audit: "centred" panels must sit in the middle of the scene; Review is "free" (the card moves).
 */
export function Stage({ cover, progress, sunDown = false, scene = "centred", className = "", children }: { cover: CoverId; progress: number; sunDown?: boolean; scene?: "centred" | "free"; className?: string; children: ReactNode }) {
  return (
    <main className={`bk-stage cover-${cover}`} data-uicheck-scene={scene}>
      <Scene progress={progress} sunDown={sunDown} />
      <Shore />
      <section className={`bk-panel ${className}`} data-uicheck-panel>
        <SunStrip progress={sunDown ? 1 : progress} sunDown={sunDown} />
        {children}
      </section>
    </main>
  );
}
