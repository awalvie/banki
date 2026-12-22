/*
 * Anki's image occlusion: the shapes in the Occlusion field, which card asks which, and how to write them back.
 * Pure text work, no DOM. It follows ankitects/anki at fd8bcb46cefe (ADR 0009):
 * - `rslib/src/image_occlusion/imageocclusion.rs`: `name=value` pairs split at each `:` with no backslash in front.
 * - `rslib/src/cloze.rs` `render_image_occlusion`: card N asks the shapes of cloze N. Number 0 is asked on every card.
 * - `ts/routes/image-occlusion/shapes/*.ts`: all places and sizes are parts of the picture, 0 to 1. An angle is in
 *   ten-thousandths of a turn. A polygon moves so that the top left of its points is at `left`, `top`.
 *
 * All of it is untrusted: a number is read as a number or the shape is not drawn, and no text becomes markup.
 */
import { clozeTexts } from "./cloze";

export type Point = [x: number, y: number];

export type Shape =
  | { kind: "rect"; left: number; top: number; width: number; height: number; angle: number }
  | { kind: "ellipse"; left: number; top: number; rx: number; ry: number; angle: number }
  | { kind: "polygon"; points: Point[] }
  /** `size` is the letter height as a part of the picture's height. */
  | { kind: "text"; left: number; top: number; text: string; size: number; angle: number };

export type TextShape = Extract<Shape, { kind: "text" }>;
/** A shape that covers something. */
export type AreaShape = Exclude<Shape, TextShape>;

/** One cloze of the field. `source` is the text after `image-occlusion:`, kept as written so a save loses nothing. */
export type Mask = { numbers: number[]; source: string; shape: Shape | null };

/** A frame around a shape, in parts of the picture. */
export type Box = { left: number; top: number; width: number; height: number };

const PREFIX = "image-occlusion:";
/** Far more than a picture needs. A field with more is cut, so a hostile file cannot freeze the page. */
const MAX_MASKS = 500;
const MAX_POINTS = 1000;
const MAX_TEXT = 500;

const NUMBER = /^-?(\d+(\.\d*)?|\.\d+)(e-?\d+)?$/i;

/** A number, or `fallback` for text that is not one. Far outside the picture counts as not a number. */
function number(value: string | undefined, fallback: number, most = 100): number {
  if (value === undefined || !NUMBER.test(value)) return fallback;
  const n = Number(value);
  return Math.abs(n) <= most ? n : fallback;
}

/** Splits at each `:` that has an even number of backslashes in front (`split_on_unescaped_colon`). */
function parts(source: string): string[] {
  const out: string[] = [];
  let start = 0;
  let slashes = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === ":" && slashes % 2 === 0) {
      out.push(source.slice(start, i));
      start = i + 1;
    }
    slashes = source[i] === "\\" ? slashes + 1 : 0;
  }
  out.push(source.slice(start));
  return out;
}

const unescape = (value: string) => value.replace(/\\([\\:])/g, "$1");

/** The shape that the text after `image-occlusion:` names, or null when there is nothing to draw. */
export function parseShape(source: string): Shape | null {
  const [kind, ...rest] = parts(source);
  const props = new Map<string, string>();
  for (const part of rest) {
    const at = part.indexOf("=");
    if (at > 0) props.set(part.slice(0, at), unescape(part.slice(at + 1)));
  }
  const get = (name: string, fallback = 0) => number(props.get(name), fallback);
  const left = get("left");
  const top = get("top");
  // Stored as ten-thousandths of a turn; here in degrees.
  const angle = ((number(props.get("angle"), 0, 1e9) % 10000) / 10000) * 360;
  if (kind === "rect") {
    const [width, height] = [get("width"), get("height")];
    return width > 0 && height > 0 ? { kind, left, top, width, height, angle } : null;
  }
  if (kind === "ellipse") {
    const [rx, ry] = [get("rx"), get("ry")];
    return rx > 0 && ry > 0 ? { kind, left, top, rx, ry, angle } : null;
  }
  if (kind === "polygon") {
    const points = (props.get("points") ?? "").trim().split(/\s+/).slice(0, MAX_POINTS).flatMap((pair): Point[] => {
      const [x, y] = pair.split(",").map((n) => number(n, NaN));
      return Number.isNaN(x) || y === undefined || Number.isNaN(y) ? [] : [[x, y]];
    });
    if (points.length < 3) return null;
    const dx = left - Math.min(...points.map((p) => p[0]));
    const dy = top - Math.min(...points.map((p) => p[1]));
    return { kind, points: points.map(([x, y]) => [x + dx, y + dy]) };
  }
  if (kind === "text") {
    const text = (props.get("text") ?? "").slice(0, MAX_TEXT);
    // Anki: the letters are `fs` of the picture's height, times `scale`.
    const size = get("fs", 0.05) * get("scale", 1);
    return text.trim() !== "" && size > 0 ? { kind, left, top, text, size, angle } : null;
  }
  return null;
}

/** The shapes of an Occlusion field, in order. */
export const readMasks = (field: string): Mask[] =>
  clozeTexts(field)
    .filter((c) => c.text.startsWith(PREFIX))
    .slice(0, MAX_MASKS)
    .map(({ numbers, text }) => {
      const source = text.slice(PREFIX.length);
      return { numbers, source, shape: parseShape(source) };
    });

/** The Occlusion field for these shapes, as Anki writes it. */
export const writeMasks = (masks: Mask[]): string => masks.map((m) => `{{c${m.numbers.join(",")}::${PREFIX}${m.source}}}<br>`).join("");

/** Anki's `floatToDisplay` (`shapes/lib.ts`), byte for byte: at most 4 decimals, "1" is "1.". */
export const display = (n: number): string => (Number.isNaN(n) || n === 0 ? ".0000" : n.toFixed(4).replace(/^0+|0+$/g, ""));

/** `source` with these pairs set; `null` takes a pair out. The other pairs stay as written. */
function withProps(source: string, set: Record<string, string | null>): string {
  const [kind, ...rest] = parts(source);
  const left = new Map(Object.entries(set));
  const kept = rest.flatMap((part) => {
    const name = part.slice(0, part.indexOf("="));
    if (!left.has(name)) return [part];
    const value = left.get(name)!;
    left.delete(name);
    return value === null ? [] : [`${name}=${value}`];
  });
  for (const [name, value] of left) if (value !== null) kept.push(`${name}=${value}`);
  return [kind, ...kept].join(":");
}

const withSource = (mask: Mask, source: string): Mask => ({ numbers: mask.numbers, source, shape: parseShape(source) });

/** A new rectangle. */
export const rectMask = (n: number, box: Box, hideAll: boolean): Mask => {
  const source = `rect:left=${display(box.left)}:top=${display(box.top)}:width=${display(box.width)}:height=${display(box.height)}${hideAll ? ":oi=1" : ""}`;
  return { numbers: [n], source, shape: parseShape(source) };
};

/** The frame of a shape, without its turn. */
export function frameOf(shape: Shape): Box {
  if (shape.kind === "rect") return { left: shape.left, top: shape.top, width: shape.width, height: shape.height };
  if (shape.kind === "ellipse") return { left: shape.left, top: shape.top, width: shape.rx * 2, height: shape.ry * 2 };
  if (shape.kind === "text") return { left: shape.left, top: shape.top, width: 0, height: shape.size };
  const xs = shape.points.map((p) => p[0]);
  const ys = shape.points.map((p) => p[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** The mask moved and sized to `box`. A polygon keeps its form inside it. */
export function placeMask(mask: Mask, box: Box): Mask {
  const { shape } = mask;
  if (!shape || shape.kind === "text") return mask;
  const at = { left: display(box.left), top: display(box.top) };
  if (shape.kind === "rect") return withSource(mask, withProps(mask.source, { ...at, width: display(box.width), height: display(box.height) }));
  if (shape.kind === "ellipse") return withSource(mask, withProps(mask.source, { ...at, rx: display(box.width / 2), ry: display(box.height / 2) }));
  const was = frameOf(shape);
  const points = shape.points.map(([x, y]) => {
    const to = (v: number, from: number, size: number, start: number, length: number) => start + (size > 0 ? ((v - from) / size) * length : 0);
    return `${display(to(x, was.left, was.width, box.left, box.width))},${display(to(y, was.top, was.height, box.top, box.height))}`;
  });
  return withSource(mask, withProps(mask.source, { ...at, points: points.join(" ") }));
}

/** "Hide all, guess one": the other boxes stay covered. Anki marks each shape with `oi=1`. */
export const hidesAll = (masks: Mask[]): boolean => masks.some((m) => parts(m.source).includes("oi=1"));

export const setHideAll = (masks: Mask[], hideAll: boolean): Mask[] => masks.map((m) => withSource(m, withProps(m.source, { oi: hideAll ? "1" : null })));

/** The card numbers of the shapes: one card per number. A text is a label, not a thing to ask. */
export const cardNumbers = (masks: Mask[]): number[] =>
  [...new Set(masks.flatMap((m) => (m.shape && m.shape.kind !== "text" ? m.numbers.filter((n) => n > 0) : [])))].sort((a, b) => a - b);

/** The lowest number that is not taken. Pass the numbers the note had too, so a new box never takes an old card's progress. */
export function freeNumber(taken: Iterable<number>): number {
  const used = new Set(taken);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** What card `n` draws over the picture. */
export type FaceShapes = {
  /** The boxes this card asks: covered on the front, open on the answer. */
  asked: AreaShape[];
  /** The other boxes that stay covered on both sides. */
  covered: AreaShape[];
  texts: TextShape[];
};

export function faceShapes(masks: Mask[], n: number): FaceShapes {
  const face: FaceShapes = { asked: [], covered: [], texts: [] };
  for (const { numbers, shape, source } of masks) {
    if (!shape) continue;
    if (shape.kind === "text") face.texts.push(shape);
    else if (numbers.includes(n) || numbers.includes(0)) face.asked.push(shape);
    else if (parts(source).includes("oi=1")) face.covered.push(shape);
  }
  return face;
}
