/** Pictures and sound travel apart from the rows, by the SHA-256 of their bytes (ADR 0018). */
import { mediaNamesIn, renameMediaIn, safeMediaName } from "../apkg/media";
import { sha1, sha256Hex } from "../crypto";
import { isStatic, withHash } from "../import/plan";
import { namesInUse } from "../media";
import type { Statement, Store } from "../store";
import type { SyncApi } from "./api";
import { readState } from "./local";
import { MAX_MEDIA_BYTES } from "./wire";

/** Names asked for in one request. */
const PER_REQUEST = 500;

/**
 * In `sync_media.hash`: the file here is not the one the server has under its name, and no unsent note uses it.
 * It stays, and is looked at again: a note can come to use it.
 */
const KEPT = "kept";

/** Notes that this file must not be sent again. */
const settled = (name: string, hash: string): Statement => ({
  sql: "INSERT OR REPLACE INTO sync_media (name, hash) SELECT name, ? FROM media WHERE name = ? AND (SELECT enabled FROM sync_state)",
  params: [hash, name],
});

const chunks = <T>(list: T[]) => Array.from({ length: Math.ceil(list.length / PER_REQUEST) }, (_, i) => list.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));

/**
 * The name is taken on the server by other bytes: the file here gets a new name, as an import gives one, and the
 * notes that are not sent yet use that name. Notes that are sent use the server's file. True: notes or files changed.
 */
async function rename(store: Store, name: string, bytes: Uint8Array, held: string): Promise<boolean> {
  const { changes } = await readState(store);
  const fresh = withHash(name, Array.from(await sha1(bytes), (b) => b.toString(16).padStart(2, "0")).join(""));
  const notes = await store.all<{ id: number; guid: string; fields: string; changed: number }>(
    "SELECT note.id, note.guid, note.fields, s.changed FROM sync_row s JOIN note ON note.id = s.local_id WHERE s.kind = 'note' AND s.dirty",
  );
  const renames = new Map([[name, fresh]]);
  const writes = notes.flatMap(({ id, guid, fields, changed }): Statement[] => {
    const was = JSON.parse(fields) as string[];
    if (!was.some((f) => mediaNamesIn(f).includes(name))) return [];
    return [
      { sql: "UPDATE note SET fields = ? WHERE id = ?", params: [JSON.stringify(was.map((f) => renameMediaIn(f, renames))), id] },
      // The new name is not a change by a person: the note keeps its time.
      { sql: "UPDATE sync_row SET changed = ? WHERE kind = 'note' AND key = ?", params: [changed, guid] },
    ];
  });
  // A sent note that uses the name means the server's file, so the file here has to make room for it.
  const sent = await namesInUse(store, "id IN (SELECT local_id FROM sync_row WHERE kind = 'note' AND NOT dirty)", []);
  if (writes.length === 0 && !sent.has(name)) {
    await store.batch([settled(name, KEPT)]);
    return false;
  }
  await store.batch([
    { sql: "INSERT INTO sync_guard (changes) VALUES (?)", params: [changes] },
    ...(writes.length > 0 ? [{ sql: "INSERT OR IGNORE INTO media (name, bytes) VALUES (?, ?)", params: [fresh, bytes] }, ...writes] : []),
    { sql: "DELETE FROM media WHERE name = ?", params: [name] },
    { sql: "UPDATE sync_state SET media = 1" },
  ]);
  return true;
}

/**
 * Sends the files that the server does not have, one at a time. Call it before the notes go out. A file that is too
 * big for the server stays here only. `onRename`: notes changed.
 */
export async function sendMedia(store: Store, api: SyncApi, onRename: () => Promise<void>, signal?: AbortSignal): Promise<void> {
  for (let again = true, first = true; again; first = false) {
    again = false;
    const names = (
      await store.all<{ name: string }>(
        "SELECT name FROM media WHERE name NOT IN (SELECT name FROM sync_media) OR (? AND name IN (SELECT name FROM sync_media WHERE hash = ?)) ORDER BY name",
        [first ? 1 : 0, KEPT],
      )
    ).map((r) => r.name);
    for (const some of chunks(names)) {
      signal?.throwIfAborted();
      const there = await api.findMedia(some, signal);
      for (const name of some) {
        signal?.throwIfAborted();
        const [file] = await store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]);
        if (!file) continue;
        if (file.bytes.length > MAX_MEDIA_BYTES) {
          await store.batch([settled(name, "")]);
          continue;
        }
        const hash = await sha256Hex(file.bytes);
        let held: string | undefined = Object.hasOwn(there, name) ? there[name] : undefined;
        if (held === undefined) {
          // The bytes first: a name never points at bytes that are not there.
          await api.putMedia(hash, file.bytes, signal);
          held = await api.claimMedia(name, hash, signal);
        }
        if (held === hash || isStatic(name)) await store.batch([settled(name, held)]);
        else if (await rename(store, name, file.bytes, held)) {
          await onRename();
          // The new name goes in the next turn.
          again = true;
        }
      }
    }
  }
}

/** Gets the files that notes name and that are not here. It can stop and go on: what is here is not asked for again. */
export async function fetchMedia(store: Store, api: SyncApi, onFile: () => Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!(await readState(store)).media) return;
  const here = new Set((await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name));
  const missing = [...(await namesInUse(store, "1", []))].filter((name) => !here.has(name) && safeMediaName(name) === name);
  for (const some of chunks(missing)) {
    signal?.throwIfAborted();
    const there = await api.findMedia(some, signal);
    for (const name of some) {
      if (!Object.hasOwn(there, name)) continue;
      signal?.throwIfAborted();
      const hash = there[name]!;
      const bytes = await api.getMedia(hash, signal);
      if (!bytes || (await sha256Hex(bytes)) !== hash) continue;
      await store.batch([
        { sql: "INSERT OR IGNORE INTO media (name, bytes) SELECT ?, ? FROM sync_state WHERE enabled", params: [name, bytes] },
        { sql: "INSERT OR REPLACE INTO sync_media (name, hash) SELECT ?, ? WHERE changes() > 0", params: [name, hash] },
      ]);
      await onFile();
    }
  }
  await store.run("UPDATE sync_state SET media = 0");
}
