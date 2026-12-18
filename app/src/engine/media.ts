import { mediaNamesIn, safeMediaName } from "./apkg/media";
import type { Statement, Store } from "./store";

/** A stored file: its bytes and the type a browser needs to show or play it. */
export type MediaFile = { bytes: Uint8Array; type: string };

/**
 * No svg: a blob URL has the app's origin, so an svg opened in its own tab could run scripts.
 * A type that is not here is `application/octet-stream`, which a browser only downloads.
 */
const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
};

const typeOf = (name: string) => TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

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
 * that stays names it. A deleted deck inside its Undo time stays, and so do its files.
 * Nothing runs unless a deck has expired or a note went or changed since the last run (`pending_cleanup`, set by triggers),
 * so a normal start reads no notes. Run as one batch, at start-up: a card deleted in an earlier session cannot be undone, so its files are free.
 */
export async function purgeStatements(store: Store, cutoff: number): Promise<Statement[]> {
  const [expired] = await store.all("SELECT 1 FROM deck WHERE deleted_at < ? LIMIT 1", [cutoff]);
  const [pending] = await store.all("SELECT 1 FROM pending_cleanup");
  if (!expired && !pending) return [];
  const staying = await store.all<{ fields: string }>(
    `SELECT fields FROM note WHERE EXISTS (
       SELECT 1 FROM card JOIN deck ON deck.id = card.deck_id
       WHERE card.note_id = note.id AND (deck.deleted_at IS NULL OR deck.deleted_at >= ?))`,
    [cutoff],
  );
  const used = new Set<string>();
  for (const { fields } of staying) for (const field of JSON.parse(fields) as string[]) for (const name of mediaNamesIn(field)) used.add(name);
  const unused = (await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name).filter((name) => !used.has(name));
  return [
    { sql: "DELETE FROM deck WHERE deleted_at < ?", params: [cutoff] },
    ...(unused.length > 0 ? [{ sql: "DELETE FROM media WHERE name IN (SELECT value FROM json_each(?))", params: [JSON.stringify(unused)] }] : []),
    // Last, so it also clears the row the deck delete just made.
    { sql: "DELETE FROM pending_cleanup" },
  ];
}
