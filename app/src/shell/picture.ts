/**
 * A file the user gives the editor, made ready to store. A big photo is made smaller on the device. Everything else
 * stays byte for byte: small pictures, anything that moves, and SVG (it only ever shows in an `<img>`, see `objectUrl`).
 */
import type { PictureExt } from "../engine";

/** The longest edge of a picture that banki stores, in pixels. Sharp on a phone and on a card of a wide window. */
export const LONGEST_EDGE = 1600;
/** A picture inside the edge and no heavier than this stays as it is. */
export const KEEP_BYTES = 1_000_000;
const JPEG_QUALITY = 0.85;

/** The browser cannot show this file as a picture. */
export class NotAPicture extends Error {}

export type Picture = { bytes: Uint8Array; ext: PictureExt };

const MIME: Record<PictureExt, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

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

/** Loads the file as an `<img>` would. A browser turns a photo the way its camera says. */
async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch (cause) {
    throw new NotAPicture("The browser cannot read this file.", { cause });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const encode = (canvas: HTMLCanvasElement, ext: "png" | "jpg") =>
  new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject) : reject(new Error("The picture was not made smaller."))), MIME[ext], JPEG_QUALITY);
  });

const seeThrough = (context: CanvasRenderingContext2D, width: number, height: number) => {
  const { data } = context.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
};

/** Draws the picture at `size`. A photo stays a JPEG. See-through parts need PNG, and so does a PNG that stays light. */
async function redraw(img: HTMLImageElement, size: { width: number; height: number }, from: PictureExt | null): Promise<Picture> {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, size);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(img, 0, 0, size.width, size.height);
  if (from !== "jpg") {
    const clear = seeThrough(context, size.width, size.height);
    if (clear || from === "png") {
      const png = await encode(canvas, "png");
      if (clear || png.length <= KEEP_BYTES) return { bytes: png, ext: "png" };
    }
  }
  return { bytes: await encode(canvas, "jpg"), ext: "jpg" };
}

/** Throws `NotAPicture`. */
export async function preparePicture(file: Blob): Promise<Picture> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniff(bytes);
  // A kind banki does not know (BMP, HEIC) goes on only if the browser can draw it, and is then stored as PNG or JPEG.
  const img = await decode(new Blob([bytes], { type: ext ? MIME[ext] : file.type }));
  if (ext && (ext === "svg" || moves(ext, bytes))) return { bytes, ext };
  const size = fit(img.naturalWidth, img.naturalHeight);
  const inside = size.width === img.naturalWidth && size.height === img.naturalHeight;
  if (ext && inside && bytes.length <= KEEP_BYTES) return { bytes, ext };
  const smaller = await redraw(img, size, ext);
  // Inside the edge, only the weight was too much. A new file that is no lighter is no use.
  return ext && inside && smaller.bytes.length >= bytes.length ? { bytes, ext } : smaller;
}
