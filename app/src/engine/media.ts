import { mediaNamesIn, safeMediaName } from "./apkg/media";
import type { Store } from "./store";

/** A stored file: its bytes and the type a browser needs to show or play it. */
export type MediaFile = { bytes: Uint8Array; type: string };

const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
};

const typeOf = (name: string) => TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/** Reads stored files by name. A name that is not stored is left out. */
export async function readMedia(store: Store, names: string[]): Promise<Map<string, MediaFile>> {
  const wanted = [...new Set(names.flatMap((n) => safeMediaName(n) ?? []))];
  const found = new Map<string, MediaFile>();
  // One statement for each 500 names keeps the `?` count low.
  for (let at = 0; at < wanted.length; at += 500) {
    const chunk = wanted.slice(at, at + 500);
    const rows = await store.all<{ name: string; bytes: Uint8Array }>(`SELECT name, bytes FROM media WHERE name IN (${chunk.map(() => "?").join(", ")})`, chunk);
    for (const { name, bytes } of rows) found.set(name, { bytes, type: typeOf(name) });
  }
  return found;
}

/**
 * Deletes the files that no note names. Media has no owner: one file can serve notes in
 * many decks, so a file goes only when no note is left that uses it. This runs after a deck
 * goes for good, never at a card delete, so Undo of a card or a deck always finds its files.
 */
export async function dropUnusedMedia(store: Store): Promise<void> {
  const used = new Set<string>();
  for (const { fields } of await store.all<{ fields: string }>("SELECT fields FROM note")) {
    for (const field of JSON.parse(fields) as string[]) for (const name of mediaNamesIn(field)) used.add(name);
  }
  const unused = (await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name).filter((name) => !used.has(name));
  for (let at = 0; at < unused.length; at += 500) {
    const chunk = unused.slice(at, at + 500);
    await store.run(`DELETE FROM media WHERE name IN (${chunk.map(() => "?").join(", ")})`, chunk);
  }
}
