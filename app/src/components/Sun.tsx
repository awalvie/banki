import { useId } from "react";

/** The sun, drawn on a landscape. At night the same disc is a crescent: a mask cuts it, so the grain stays on the moon. `className` lets a caller move it with a CSS transition. */
export function Sun({ x, y, r, cut, className }: { x: number; y: number; r: number; cut: { dx: number; dy: number; r: number }; className?: string }) {
  const id = useId();
  const px = (n: number) => `${n}px`;
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="-3000" y="-3000" width="8000" height="8000">
        <rect x="-3000" y="-3000" width="8000" height="8000" fill="white" />
        <circle className={className} r={cut.r} style={{ fill: "black", opacity: "var(--moon-o)", cx: px(x + cut.dx), cy: px(y + cut.dy) }} />
      </mask>
      <circle className={className} r={r} mask={`url(#${id})`} style={{ fill: "var(--n-sun)", cx: px(x), cy: px(y) }} />
    </>
  );
}
