import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import { MAX_MEDIA_BYTES } from "../app/src/engine/sync/wire.ts";
import { bodyChunks } from "./body.ts";
import { transaction, type Data } from "./db.ts";
import { badRequest, HttpError, isObject, signedOut } from "./errors.ts";

const MAX_MEDIA_NAME = 1024;
export const HASH = /^[0-9a-f]{64}$/;

const fileOf = ({ dir }: Data, hash: string) => path.join(dir, "media", hash);

const goodName = (name: unknown): name is string => typeof name === "string" && name.length > 0 && name.length <= MAX_MEDIA_NAME && name.isWellFormed() && !name.includes("\0");

/** The names whose bytes this login has sent. A name with no bytes is left out, so that a device sends them again. */
export function findNames({ db }: Data, userId: string, body: unknown): { files: Record<string, string> } {
  if (!isObject(body) || !Array.isArray(body.names) || !body.names.every(goodName)) throw badRequest();
  const find = db.prepare("SELECT media_name.hash FROM media_name JOIN media USING (user_id, hash) WHERE user_id = ? AND name = ?");
  const files: [string, string][] = [];
  for (const name of body.names as string[]) {
    const found = find.get(userId, name);
    if (found) files.push([name, String(found.hash)]);
  }
  return { files: Object.fromEntries(files) };
}

/** The first claim of a name keeps it. The answer is the hash that holds the name. */
export function claimName({ db }: Data, userId: string, body: unknown): { hash: string } {
  if (!isObject(body) || !goodName(body.name) || typeof body.hash !== "string" || !HASH.test(body.hash)) throw badRequest();
  const { name, hash } = body;
  return transaction(db, () => {
    if (!db.prepare("SELECT 1 FROM user WHERE id = ?").get(userId)) throw signedOut();
    db.prepare("INSERT OR IGNORE INTO media_name (user_id, name, hash) VALUES (?, ?, ?)").run(userId, name, hash);
    return { hash: String(db.prepare("SELECT hash FROM media_name WHERE user_id = ? AND name = ?").get(userId, name)!.hash) };
  });
}

/** Writes the bytes to a temporary file, checks their hash, then gives the file its name. */
export async function putMedia(data: Data, req: IncomingMessage, hash: string, signedIn: () => string): Promise<void> {
  const temporary = path.join(data.dir, "media", "tmp", randomUUID());
  try {
    const file = await fs.promises.open(temporary, "wx");
    const made = createHash("sha256");
    try {
      for await (const chunk of bodyChunks(req, MAX_MEDIA_BYTES)) {
        made.update(chunk);
        await file.writeFile(chunk);
      }
      await file.sync();
    } finally {
      await file.close();
    }
    if (made.digest("hex") !== hash) throw new HttpError(400, "bad-hash");
    // No `await` from here: a `leave` of another login must not remove the file in between.
    const userId = signedIn();
    fs.renameSync(temporary, fileOf(data, hash));
    data.db.prepare("INSERT OR IGNORE INTO media (user_id, hash) VALUES (?, ?)").run(userId, hash);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/** The file of a hash that this login has sent, or null. */
export function mediaFile(data: Data, userId: string, hash: string): { path: string; size: number } | null {
  if (!data.db.prepare("SELECT 1 FROM media WHERE user_id = ? AND hash = ?").get(userId, hash)) return null;
  const file = fileOf(data, hash);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat ? { path: file, size: stat.size } : null;
}

/** Deletes a login: its rows, sessions and names, and the media that no other login has. */
export function deleteLogin(data: Data, userId: string): void {
  const { db } = data;
  const unused = transaction(db, () => {
    const hashes = db.prepare("SELECT hash FROM media WHERE user_id = ?").all(userId).map((row) => String(row.hash));
    db.prepare("DELETE FROM user WHERE id = ?").run(userId);
    const used = db.prepare("SELECT 1 FROM media WHERE hash = ? LIMIT 1");
    return hashes.filter((hash) => !used.get(hash));
  });
  for (const hash of unused) fs.rmSync(fileOf(data, hash), { force: true });
}

/** Removes what a stopped upload left. Only the server calls this, at its start. */
export function clearTemporary({ dir }: Data): void {
  const tmp = path.join(dir, "media", "tmp");
  for (const name of fs.readdirSync(tmp)) fs.rmSync(path.join(tmp, name), { force: true });
}
