/*
 * A picture with shapes over it: the card face on the web and on the phone, and the box editor (styles: card.css).
 * The shapes are React SVG elements made from numbers, so nothing of a deck becomes markup here.
 */
import { useLayoutEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
import { frameOf, type AreaShape, type Shape, type TextShape } from "../engine/occlusion";

/** The picture's own size in its pixels. Shapes are drawn on this grid, so a turned box keeps its form at every size. */
export type Size = { width: number; height: number };

/**
 * `image` renders one `<img>`. It stays unseen until its size is known and the shapes can cover it: a card must
 * not show its answer while it loads.
 */
export function PictureFrame({ image, children, ...svg }: { image: ReactNode; children: (size: Size) => ReactNode } & Omit<SVGProps<SVGSVGElement>, "children">) {
  const frame = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ size: Size | null; broken: boolean }>({ size: null, broken: false });
  useLayoutEffect(() => {
    const el = frame.current!;
    const read = () => {
      const img = el.querySelector("img");
      if (!img?.complete || !img.getAttribute("src")) return;
      // An SVG with no size of its own has no natural size: its box on screen stands in.
      const box = img.getBoundingClientRect();
      const [width, height] = img.naturalWidth > 0 ? [img.naturalWidth, img.naturalHeight] : [box.width, box.height];
      if (width > 0 && height > 0) setState((s) => (s.size?.width === width && s.size.height === height ? s : { size: { width, height }, broken: false }));
    };
    const broken = () => setState({ size: null, broken: true });
    read();
    // The file comes from the store after the first paint. `load` does not bubble, so listen on the way in.
    el.addEventListener("load", read, true);
    el.addEventListener("error", broken, true);
    return () => {
      el.removeEventListener("load", read, true);
      el.removeEventListener("error", broken, true);
    };
  }, []);
  const { size, broken } = state;
  return (
    <div
      ref={frame}
      className={`bk-occ${size || broken ? " is-ready" : ""}`}
      style={size ? { width: `min(100%, calc(var(--occ-max) * ${size.width / size.height}))`, aspectRatio: `${size.width} / ${size.height}` } : undefined}
    >
      {image}
      {size && <svg viewBox={`0 0 ${size.width} ${size.height}`} {...svg}>{children(size)}</svg>}
    </div>
  );
}

/** A rectangle, ellipse or polygon. A turn goes round its top left corner, as in Anki. */
export function ShapeArea({ shape, size: { width: w, height: h }, ...props }: { shape: AreaShape; size: Size } & SVGProps<SVGRectElement & SVGEllipseElement & SVGPolygonElement>) {
  if (shape.kind === "polygon") return <polygon {...props} points={shape.points.map(([x, y]) => `${x * w},${y * h}`).join(" ")} />;
  const [x, y] = [shape.left * w, shape.top * h];
  const transform = shape.angle ? `rotate(${shape.angle} ${x} ${y})` : undefined;
  if (shape.kind === "rect") return <rect {...props} x={x} y={y} width={shape.width * w} height={shape.height * h} transform={transform} />;
  return <ellipse {...props} cx={x + shape.rx * w} cy={y + shape.ry * h} rx={shape.rx * w} ry={shape.ry * h} transform={transform} />;
}

/** A mark in the middle of a shape: the "?" of the asked box, or a box number in the editor. */
export function ShapeMark({ shape, size: { width: w, height: h }, children }: { shape: Shape; size: Size; children: ReactNode }) {
  const box = frameOf(shape);
  return (
    <text className="bk-occ-mark" x={(box.left + box.width / 2) * w} y={(box.top + box.height / 2) * h} fontSize={Math.min(box.width * w, box.height * h) * 0.6} dy="0.35em">
      {children}
    </text>
  );
}

/** A label of the picture, black on a white edge as Anki draws it. */
export function ShapeText({ shape, size: { width: w, height: h } }: { shape: TextShape; size: Size }) {
  const [x, y] = [shape.left * w, shape.top * h];
  const letters = shape.size * h;
  return (
    <text className="bk-occ-text" x={x} y={y} fontSize={letters} transform={shape.angle ? `rotate(${shape.angle} ${x} ${y})` : undefined}>
      {shape.text.split("\n").map((line, i) => <tspan key={i} x={x} dy={i === 0 ? "0.9em" : "1.2em"}>{line}</tspan>)}
    </text>
  );
}
