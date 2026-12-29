import { KINDS, MAX_PAGE, MAX_PUSH, MAX_PUSH_BYTES, SYNC_FORMAT, type Kind, type PushRow, type Pushed } from "../app/src/engine/sync/wire.ts";
import { transaction, type Data } from "./db.ts";
import { badRequest, HttpError, isObject, signedOut, tooBig } from "./errors.ts";

const MAX_KEY_LENGTH = 1024;
const MAX_DEPTH = 32;

/** JSON with the keys of each object in order, so that two equal values give the same text. */
function canonical(value: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) throw badRequest();
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v, depth + 1)).join(",")}]`;
  if (!isObject(value)) return JSON.stringify(value);
  const entries = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key], depth + 1)}`);
  return `{${entries.join(",")}}`;
}

const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

type Checked = Omit<PushRow, "data"> & { data: string | null };

function checkRow(row: unknown): Checked {
  if (!isObject(row)) throw badRequest();
  const { kind, key, changed, deleted, base, data } = row;
  if (!KINDS.includes(kind as Kind)) throw badRequest();
  // A string with half a character or a NUL would not come back from SQLite as it was.
  if (typeof key !== "string" || !key || key.length > MAX_KEY_LENGTH || !key.isWellFormed() || key.includes("\0")) throw badRequest();
  if (!count(changed) || !count(base) || typeof deleted !== "boolean") throw badRequest();
  if (deleted ? data !== null : !isObject(data)) throw badRequest();
  return { kind: kind as Kind, key, changed, deleted, base, data: deleted ? null : canonical(data) };
}

/** All rows are checked first, then written in one transaction. */
export function push({ db }: Data, userId: string, body: unknown): Pushed {
  if (!isObject(body) || typeof body.format !== "number") throw badRequest();
  if (body.format !== SYNC_FORMAT) throw new HttpError(409, "format");
  if (!Array.isArray(body.rows)) throw badRequest();
  if (body.rows.length > MAX_PUSH) throw tooBig();
  const rows = body.rows.map(checkRow);

  return transaction(db, () => {
    const user = db.prepare("SELECT seq FROM user WHERE id = ?").get(userId);
    if (!user) throw signedOut();
    let seq = Number(user.seq);
    const find = db.prepare("SELECT seq, changed, deleted, data FROM row WHERE user_id = ? AND kind = ? AND key = ?");
    const write = db.prepare("INSERT OR REPLACE INTO row (user_id, kind, key, seq, changed, deleted, data) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const seqs = rows.map((row) => {
      const newest = find.get(userId, row.kind, row.key);
      if (newest) {
        const same = Number(newest.changed) === row.changed && Boolean(newest.deleted) === row.deleted && newest.data === row.data;
        if (same) return Number(newest.seq);
        if (Number(newest.seq) !== row.base) return null;
      }
      // With no row here, any base is taken: a server that lost data must not refuse the row for ever.
      write.run(userId, row.kind, row.key, ++seq, row.changed, Number(row.deleted), row.data);
      return seq;
    });
    db.prepare("UPDATE user SET seq = ? WHERE id = ?").run(seq, userId);
    return { seqs };
  });
}

function param(query: URLSearchParams, name: string, fallback: number): number {
  const text = query.get(name);
  if (text === null) return fallback;
  if (!/^\d{1,15}$/.test(text)) throw badRequest();
  return Number(text);
}

/** A `Page` as JSON text. A page ends early when its rows are large: `more` is then true. */
export function page({ db }: Data, userId: string, query: URLSearchParams): string {
  const after = param(query, "after", 0);
  const limit = Math.min(param(query, "limit", MAX_PAGE), MAX_PAGE);
  if (limit < 1) throw badRequest();
  const found = db.prepare("SELECT kind, key, seq, changed, deleted, data FROM row WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?");
  const rows: string[] = [];
  let size = 0;
  let more = false;
  for (const row of found.iterate(userId, after, limit + 1)) {
    const { kind, key, seq, changed, deleted, data } = row as { kind: string; key: string; seq: number; changed: number; deleted: number; data: string | null };
    size += data?.length ?? 0;
    if (rows.length === limit || (rows.length > 0 && size > MAX_PUSH_BYTES)) {
      more = true;
      break;
    }
    // `data` is JSON text already.
    rows.push(`{"kind":${JSON.stringify(kind)},"key":${JSON.stringify(key)},"seq":${seq},"changed":${changed},"deleted":${Boolean(deleted)},"data":${data ?? "null"}}`);
  }
  return `{"rows":[${rows.join(",")}],"more":${more}}`;
}
