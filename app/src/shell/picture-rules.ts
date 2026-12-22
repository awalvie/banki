/**
 * A file the user gives the editor, made ready to store. A big photo is made smaller on the device. Everything else
 * stays byte for byte: small pictures, anything that moves, and SVG (it only ever shows in an `<img>`, see `objectUrl`).
 * The rules are here, for the web (`picture.ts`) and the phone app. No DOM: each of them draws with its own tools.
 */
import type { NewPicture, PictureExt } from "../engine";

/** The longest edge of a picture that banki stores, in pixels. Sharp on a phone and on a card of a wide window. */
export const LONGEST_EDGE = 1600;
/** A picture inside the edge and no heavier than this stays as it is. */
export const KEEP_BYTES = 1_000_000;
export const JPEG_QUALITY = 0.85;

/** The device cannot show this file as a picture. */
export class NotAPicture extends Error {}

export type Picture = { bytes: Uint8Array; ext: PictureExt };

export const MIME: Record<PictureExt, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
const has = (bytes: Uint8Array, mark: string) => {
  for (let at = bytes.indexOf(mark.charCodeAt(0)); at >= 0; at = bytes.indexOf(mark.charCodeAt(0), at + 1)) {
    if (ascii(bytes, at, at + mark.length) === mark) return true;
  }
  return false;
};

/** The kind of file, from its first bytes. A file name or the type the system gives can be wrong. null: not one banki stores. */
export function sniff(bytes: Uint8Array): PictureExt | null {
  if (ascii(bytes, 1, 4) === "PNG" && bytes[0] === 0x89) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (/^GIF8[79]a/.test(ascii(bytes, 0, 6))) return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  if (ascii(bytes, 4, 8) === "ftyp" && /^avi[fs]/.test(ascii(bytes, 8, 12))) return "avif";
  const start = new TextDecoder().decode(bytes.subarray(0, 1000)).trimStart();
  return /^(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(start) ? "svg" : null;
}

/** A GIF, an animated PNG, WebP or AVIF. Drawing one would keep its first frame only. */
export function moves(ext: PictureExt, bytes: Uint8Array): boolean {
  if (ext === "gif") return true;
  if (ext === "png") return has(bytes, "acTL");
  if (ext === "webp") return has(bytes.subarray(0, 100), "ANIM");
  return ext === "avif" && ascii(bytes, 8, 12) === "avis";
}

/** The size to draw a picture at: the same, or with its longest edge cut to `LONGEST_EDGE`. */
export function fit(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, LONGEST_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A picture that the device could read, ready to draw at another size. */
export type Drawing = {
  width: number;
  height: number;
  encode: (size: { width: number; height: number }, ext: "png" | "jpg") => Promise<Uint8Array>;
  /** Has the picture, drawn at `size`, a see-through part? */
  seeThrough: (size: { width: number; height: number }) => Promise<boolean>;
};

/** Draws the picture at `size`. A photo stays a JPEG. See-through parts need PNG, and so does a PNG that stays light. */
async function redraw(drawing: Drawing, size: { width: number; height: number }, from: PictureExt | null): Promise<Picture> {
  if (from !== "jpg") {
    const png = from === "png" ? await drawing.encode(size, "png") : null;
    if (png && png.length <= KEEP_BYTES) return { bytes: png, ext: "png" };
    // Asked last: the phone has to read the whole picture for this.
    if (await drawing.seeThrough(size)) return { bytes: png ?? (await drawing.encode(size, "png")), ext: "png" };
  }
  return { bytes: await drawing.encode(size, "jpg"), ext: "jpg" };
}

/** Makes the file ready to store. `decode` throws `NotAPicture` when the device cannot draw it. */
export async function prepare(bytes: Uint8Array, decode: (ext: PictureExt | null) => Promise<Drawing>): Promise<Picture> {
  const ext = sniff(bytes);
  // A kind banki does not know (BMP, HEIC) goes on only if the device can draw it, and is then stored as PNG or JPEG.
  const drawing = await decode(ext);
  if (ext && (ext === "svg" || moves(ext, bytes))) return { bytes, ext };
  const size = fit(drawing.width, drawing.height);
  const inside = size.width === drawing.width && size.height === drawing.height;
  if (ext && inside && bytes.length <= KEEP_BYTES) return { bytes, ext };
  const smaller = await redraw(drawing, size, ext);
  // Inside the edge, only the weight was too much. A new file that is no lighter is no use.
  return ext && inside && smaller.bytes.length >= bytes.length ? { bytes, ext } : smaller;
}

export type Side = "front" | "back";

/**
 * A picture of one side of the card being written: its `<img>` tag, and whether it goes before or after the text.
 * A picture added now also has its file, which is stored only when the card is saved. `url` shows it until then.
 */
export type EditedPicture = { tag: string; before: boolean; added?: NewPicture & { url: string } };

export const openPictures = ({ before, after }: { before: string[]; after: string[] }): EditedPicture[] => [
  ...before.map((tag) => ({ tag, before: true })),
  ...after.map((tag) => ({ tag, before: false })),
];

/** The tags that go before and after the text of a field, for `saveField`. */
export const pictureParts = (pictures: EditedPicture[]): [string[], string[]] =>
  [true, false].map((before) => pictures.filter((p) => p.before === before).map((p) => p.tag)) as [string[], string[]];

/** The files that a save stores with the card. */
export const addedPictures = (pictures: EditedPicture[]): NewPicture[] =>
  pictures.flatMap((p) => (p.added ? [{ name: p.added.name, bytes: p.added.bytes }] : []));

export const NOT_A_PICTURE = "banki can't use that file as a picture.";
export const PICTURE_FAILED = "banki couldn't add the picture.";
