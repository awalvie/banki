import { placeMask, type Box, type Mask } from "../engine/occlusion";

// The sums of the box editor of a picture card that the web and the phone app share. Parts of the picture, 0 to 1.

/** One step of the arrow keys, and the smallest side of a box. */
export const STEP = 0.01;
export const SMALLEST = 0.02;

export const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** A box of the editor, with a name that stays while its mask changes. */
export type Item = { key: number; mask: Mask };

export const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** The frame, made to fit in the picture. */
export const inside = ({ left, top, width, height }: Box): Box => {
  const [w, h] = [clamp(width, SMALLEST, 1), clamp(height, SMALLEST, 1)];
  return { left: clamp(left, 0, 1 - w), top: clamp(top, 0, 1 - h), width: w, height: h };
};

/** The frame between two points of the picture. */
export const between = (a: [number, number], b: [number, number]): Box => ({ left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) });

/** `list` with the box `key` in the frame. */
export const place = (list: Item[], key: number, frame: Box): Item[] => list.map((i) => (i.key === key ? { key, mask: placeMask(i.mask, inside(frame)) } : i));
