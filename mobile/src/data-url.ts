import type { MediaFile } from "../../app/src/engine";

// A stored file as one string. It is how a picture or a sound gets into the card face, which has no access to
// files or the network.

/** How many bytes go to `String.fromCharCode` at once: more is too many arguments. */
const CHUNK = 0x8000;

export function dataUrl({ bytes, type }: MediaFile): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]));
  return `data:${type};base64,${btoa(parts.join(""))}`;
}

/** The file of a `dataUrl`. */
export function fromDataUrl(url: string): MediaFile {
  const comma = url.indexOf(",");
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, type: url.slice("data:".length, url.indexOf(";")) };
}
