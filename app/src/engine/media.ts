import { fieldAddresses, mediaKeptBy, mediaKeptByFields, mediaNamesIn, safeMediaName } from "./apkg/media";
import { sha1 } from "./crypto";
import { noteTypeTexts } from "./kept-note-type";
import type { Statement, Store } from "./store";

/** A stored file: its bytes and the type a browser needs to show or play it. */
export type MediaFile = { bytes: Uint8Array; type: string };

/**
 * A type that is not here is `application/octet-stream`, which a browser only downloads.
 * An SVG can hold scripts. The screen must show it from a data: address, never from a blob: address (see `objectUrl`).
 */
const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
};

const typeOf = (name: string) => TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/** The kinds of picture banki takes in, by file ending. */
export type PictureExt = "png" | "jpg" | "gif" | "webp" | "avif" | "svg";

/** A picture to store, under the name that card text will use for it. */
export type NewPicture = { name: string; bytes: Uint8Array };

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * `paste-<SHA-1 of the bytes>.png`, as Anki names a pasted picture (`aqt/editor.py`, `_pasted_image_filename`).
 * So one picture is stored once. A file here with that name and other bytes keeps it, and the new one gets a number.
 */
export async function newPictureName(store: Store, bytes: Uint8Array, ext: PictureExt): Promise<string> {
  const hash = Array.from(await sha1(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  for (let n = 1; ; n++) {
    const name = `paste-${hash}${n === 1 ? "" : `-${n}`}.${ext}`;
    const [here] = await store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]);
    if (!here || sameBytes(here.bytes, bytes)) return name;
  }
}

/** Writes the new pictures that `fields` name. A picture that no field names is not stored. */
export function pictureStatements(pictures: NewPicture[], fields: string[]): Statement[] {
  const named = new Set(fields.flatMap(mediaNamesIn));
  if (pictures.some(({ name }) => safeMediaName(name) !== name || !typeOf(name).startsWith("image/"))) throw new Error("That is not a picture name.");
  return pictures.filter((p) => named.has(p.name)).map(({ name, bytes }) => ({ sql: "INSERT OR IGNORE INTO media (name, bytes) VALUES (?, ?)", params: [name, bytes] }));
}

/** Reads stored files by name. A name that is not stored is left out. One statement: a card names a few files. */
export async function readMedia(store: Store, names: string[]): Promise<Map<string, MediaFile>> {
  const wanted = [...new Set(names.flatMap((n) => safeMediaName(n) ?? []))];
  if (wanted.length === 0) return new Map();
  const rows = await store.all<{ name: string; bytes: Uint8Array }>("SELECT name, bytes FROM media WHERE name IN (SELECT value FROM json_each(?))", [JSON.stringify(wanted)]);
  return new Map(rows.map(({ name, bytes }) => [name, { bytes, type: typeOf(name) }]));
}

/**
 * The statements that drop the decks deleted before `cutoff`, and then the files no note uses.
 * Media has no owner: one file can serve notes in many decks, so a file goes only when no note
 * that stays names it, in its fields or in the templates and CSS of its note type (also a field that a template uses as a file address). A name that starts with `_`
 * never goes: Anki keeps such files for templates, which may build the name in a script. A deleted deck inside its Undo time stays, and so do its files.
 * Nothing runs unless a deck has expired or a note went or changed since the last run (`pending_cleanup`, set by triggers),
 * so a normal start reads no notes. Run as one batch, at start-up: a card deleted in an earlier session cannot be undone, so its files are free.
 */
export async function purgeStatements(store: Store, cutoff: number): Promise<Statement[]> {
  const [expired] = await store.all("SELECT 1 FROM deck WHERE deleted_at < ? LIMIT 1", [cutoff]);
  const [pending] = await store.all("SELECT 1 FROM pending_cleanup");
  if (!expired && !pending) return [];
  const stays = `EXISTS (
       SELECT 1 FROM card JOIN deck ON deck.id = card.deck_id
       WHERE card.note_id = note.id AND (deck.deleted_at IS NULL OR deck.deleted_at >= ?))`;
  const notes = await store.all<{ fields: string }>(`SELECT fields FROM note WHERE ${stays}`, [cutoff]);
  // Each note type once: many notes share one.
  const types = await store.all<{ source: string }>(`SELECT DISTINCT source FROM note WHERE source IS NOT NULL AND ${stays}`, [cutoff]);
  const used = new Set<string>();
  const use = (text: string) => { for (const name of mediaKeptBy(text)) used.add(name); };
  for (const { fields } of notes) (JSON.parse(fields) as string[]).forEach(use);
  for (const { source } of types) {
    const type = JSON.parse(source);
    noteTypeTexts(type).forEach(use);
    // A template that names a file from a field: read the fields of its notes again. Few note types do this.
    const addresses = fieldAddresses(noteTypeTexts(type));
    if (addresses.length === 0) continue;
    for (const { fields } of await store.all<{ fields: string }>(`SELECT fields FROM note WHERE source = ? AND ${stays}`, [source, cutoff])) {
      for (const name of mediaKeptByFields(addresses, type.fields, JSON.parse(fields))) used.add(name);
    }
  }
  const unused = (await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name).filter((name) => !name.startsWith("_") && !used.has(name));
  return [
    { sql: "DELETE FROM deck WHERE deleted_at < ?", params: [cutoff] },
    ...(unused.length > 0 ? [{ sql: "DELETE FROM media WHERE name IN (SELECT value FROM json_each(?))", params: [JSON.stringify(unused)] }] : []),
    // Last, so it also clears the row the deck delete just made.
    { sql: "DELETE FROM pending_cleanup" },
  ];
}
