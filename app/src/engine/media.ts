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
  // Anki's audio endings (qt/aqt/sound.py `AUDIO_EXTENSIONS`), and aac.
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", spx: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", "3gp": "audio/3gpp",
  // Anki plays any other ending of a [sound:] mark as video (`VideoPlayer` there). These are the ones banki shows.
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg", mkv: "video/x-matroska", avi: "video/x-msvideo", mpg: "video/mpeg", mpeg: "video/mpeg",
};

const extensionOf = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
export const mediaType = (name: string) => TYPES[extensionOf(name)] ?? "application/octet-stream";
export const isVideoName = (name: string) => mediaType(name).startsWith("video/");
export const isAudioName = (name: string) => mediaType(name).startsWith("audio/");
/** The mark that puts a stored sound in a field, as Anki writes it (`fnameToLink`). */
export const soundMark = (name: string) => `[sound:${name.replaceAll("&", "&amp;")}]`;

/** The kinds of picture banki takes in, by file ending. */
export type PictureExt = "png" | "jpg" | "gif" | "webp" | "avif" | "svg";

/** A file to store, a picture or a sound, under the name that card text will use for it. */
export type NewPicture = { name: string; bytes: Uint8Array };

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * `paste-<SHA-1 of the bytes>.png`, as Anki names a pasted picture (`aqt/editor.py`, `_pasted_image_filename`).
 * So one picture is stored once. A file here with that name and other bytes keeps it, and the new one gets a number.
 */
export async function newPictureName(store: Store, bytes: Uint8Array, ext: PictureExt): Promise<string> {
  const hash = await hashOf(bytes);
  for (let n = 1; ; n++) {
    const name = `paste-${hash}${n === 1 ? "" : `-${n}`}.${ext}`;
    const [here] = await store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]);
    if (!here || sameBytes(here.bytes, bytes)) return name;
  }
}

const hashOf = async (bytes: Uint8Array) => Array.from(await sha1(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/** Anki's limit for a file name, in bytes (rslib `sync/media/mod.rs`, `MAX_MEDIA_FILENAME_LENGTH`). */
const NAME_BYTES = 120;

/** `stem` cut so that `stem` and `tail` fit in the limit. */
function cut(stem: string, tail: string): string {
  const size = (text: string) => new TextEncoder().encode(text).length;
  const chars = [...stem];
  while (chars.length > 1 && size(chars.join("") + tail) > NAME_BYTES) chars.pop();
  return chars.join("") + tail;
}

/**
 * The name for a sound file that the user gives, as Anki makes it (rslib `media/files.rs`, `normalize_filename` and
 * `add_data_to_folder_uniquely`): no signs that a system refuses, lower case, and its SHA-1 after the name when
 * another file has that name. `..` and `%20` also go: banki would read such a name as another one.
 * `pending` are files that are not saved yet.
 */
export async function newSoundName(store: Store, wanted: string, bytes: Uint8Array, pending: NewPicture[] = []): Promise<string> {
  let name = wanted
    .normalize("NFC")
    .toLowerCase()
    .replace(/[[\]<>:"/?*^\\|\u0000-\u001f\u007f]/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/%(?=[0-9a-f]{2})/g, "")
    .replace(/\.{2,}/g, ".")
    .trim()
    .replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])($|\..*$)/, "$1_$2")
    .replace(/[ .]$/, "$&_");
  const dot = name.lastIndexOf(".");
  const stem = name.slice(0, dot) || "sound";
  const ext = name.slice(dot);
  name = cut(stem, ext);
  const [here] = await store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]);
  const taken = [here, ...pending.filter((p) => p.name === name)].some((f) => f && !sameBytes(f.bytes, bytes));
  return taken ? cut(stem, `-${await hashOf(bytes)}${ext}`) : name;
}

/** Writes the new pictures and sounds that `fields` name. A file that no field names is not stored. */
export function pictureStatements(pictures: NewPicture[], fields: string[]): Statement[] {
  const named = new Set(fields.flatMap(mediaNamesIn));
  if (pictures.some(({ name }) => safeMediaName(name) !== name || !/^(image|audio)\//.test(mediaType(name)))) throw new Error("That is not a picture or sound name.");
  return pictures.filter((p) => named.has(p.name)).map(({ name, bytes }) => ({ sql: "INSERT OR IGNORE INTO media (name, bytes) VALUES (?, ?)", params: [name, bytes] }));
}

/** Reads stored files by name. A name that is not stored is left out. One statement: a card names a few files. */
export async function readMedia(store: Store, names: string[]): Promise<Map<string, MediaFile>> {
  const wanted = [...new Set(names.flatMap((n) => safeMediaName(n) ?? []))];
  if (wanted.length === 0) return new Map();
  const rows = await store.all<{ name: string; bytes: Uint8Array }>("SELECT name, bytes FROM media WHERE name IN (SELECT value FROM json_each(?))", [JSON.stringify(wanted)]);
  return new Map(rows.map(({ name, bytes }) => [name, { bytes, type: mediaType(name) }]));
}

/** The names of the files that the notes which `stays` picks use, in their fields, templates and CSS. */
export async function namesInUse(store: Store, stays: string, params: number[]): Promise<Set<string>> {
  const notes = await store.all<{ fields: string }>(`SELECT fields FROM note WHERE ${stays}`, params);
  // Each note type once: many notes share one.
  const types = await store.all<{ source: string }>(`SELECT DISTINCT source FROM note WHERE source IS NOT NULL AND ${stays}`, params);
  const used = new Set<string>();
  const use = (text: string) => { for (const name of mediaKeptBy(text)) used.add(name); };
  for (const { fields } of notes) (JSON.parse(fields) as string[]).forEach(use);
  for (const { source } of types) {
    const type = JSON.parse(source);
    noteTypeTexts(type).forEach(use);
    // A template that names a file from a field: read the fields of its notes again. Few note types do this.
    const addresses = fieldAddresses(noteTypeTexts(type));
    if (addresses.length === 0) continue;
    for (const { fields } of await store.all<{ fields: string }>(`SELECT fields FROM note WHERE source = ? AND ${stays}`, [source, ...params])) {
      for (const name of mediaKeptByFields(addresses, type.fields, JSON.parse(fields))) used.add(name);
    }
  }
  return used;
}

/** Deletes those of these files that no note uses, by the rules of `purgeStatements`. */
export async function removeUnused(store: Store, names: string[]): Promise<void> {
  if (names.length === 0) return;
  // Every note counts, also one in a deck that Undo can still bring back.
  const used = await namesInUse(store, "1", []);
  const unused = names.filter((name) => !name.startsWith("_") && !used.has(name));
  await store.run("DELETE FROM media WHERE name IN (SELECT value FROM json_each(?))", [JSON.stringify(unused)]);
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
  const used = await namesInUse(
    store,
    `EXISTS (
       SELECT 1 FROM card JOIN deck ON deck.id = card.deck_id
       WHERE card.note_id = note.id AND (deck.deleted_at IS NULL OR deck.deleted_at >= ?))`,
    [cutoff],
  );
  const unused = (await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name).filter((name) => !name.startsWith("_") && !used.has(name));
  // Sync dates these deletes at the time the person deleted the deck, not now: a card changed since then stays (ADR 0018).
  return [
    { sql: "UPDATE sync_state SET delete_at = (SELECT MIN(deleted_at) FROM deck WHERE deleted_at < ?) WHERE enabled", params: [cutoff] },
    { sql: "DELETE FROM deck WHERE deleted_at < ?", params: [cutoff] },
    ...(unused.length > 0 ? [{ sql: "DELETE FROM media WHERE name IN (SELECT value FROM json_each(?))", params: [JSON.stringify(unused)] }] : []),
    { sql: "UPDATE sync_state SET delete_at = NULL WHERE enabled" },
    // Last, so it also clears the row the deck delete just made.
    { sql: "DELETE FROM pending_cleanup" },
  ];
}
