/** One sync: get the new rows, merge them, send the changed ones, and start again if the server had a newer one. */
import { insertRows } from "../rows";
import type { Store } from "../store";
import { SignedOut, WrongFormat, type SyncApi } from "./api";
import { ANSWER_SQL, readLocal, readState, SEEN, type Data, type LocalRow } from "./local";
import { fetchMedia, sendMedia } from "./media";
import { mergeWaiting, NeedsAll } from "./merge";
import { sendAllAgain } from "./state";
import { MAX_PAGE, MAX_PUSH, MAX_PUSH_BYTES, SYNC_FORMAT, type Kind, type PushRow } from "./wire";

export type SyncOptions = {
  api: SyncApi;
  /** During a review: send, and take nothing in, so a card never changes under a person's hand. */
  sendOnly?: boolean;
  signal?: AbortSignal;
};

/** `unsent`: changes that still wait, for example ones made while the sync ran. */
export type SyncResult = { unsent: number };

type Hooks = {
  /** Rows were written. `content`: decks, cards' words or choices changed. */
  onWrite: (content: boolean) => Promise<void>;
  /** Pictures or sound came in. */
  onFiles: () => void;
  maxName: number;
};

/** Rounds of get, merge and send before a sync gives up and leaves the rest for the next one. */
const ROUNDS = 8;
/** Tries of one merge while a person keeps writing. */
const TRIES = 20;
/** How often a long fetch of files says that some came in. */
const FILES_EVERY_MS = 3000;
/** Room left under the server's limit for one push. */
const PUSH_BYTES = MAX_PUSH_BYTES - 64 * 1024;

/** Gets the rows after the last one that waits or is merged; `all` gets every row. Gives how many came. */
async function pull(store: Store, api: SyncApi, all: boolean, signal?: AbortSignal): Promise<number> {
  const [{ last }] = await store.all<{ last: number }>("SELECT MAX(seq, COALESCE((SELECT MAX(seq) FROM sync_waiting), 0)) AS last FROM sync_state");
  let after = all ? 0 : last;
  let count = 0;
  for (;;) {
    signal?.throwIfAborted();
    const page = await api.rows(after, MAX_PAGE, signal);
    if (page.rows.length === 0) return count;
    const rows = page.rows.map((r) => ({ kind: r.kind, key: r.key, seq: r.seq, changed: r.changed, deleted: r.deleted ? 1 : 0, data: r.data === null ? null : JSON.stringify(r.data) }));
    await store.batch(
      insertRows("sync_waiting", rows).map((s) => ({
        ...s,
        sql: `${s.sql} ON CONFLICT (kind, key) DO UPDATE SET seq = excluded.seq, changed = excluded.changed, deleted = excluded.deleted, data = excluded.data`,
      })),
    );
    count += rows.length;
    after = page.rows.at(-1)!.seq;
    if (!page.more) return count;
  }
}

/** Answers before schedules: a schedule that is on the server never counts an answer that is not. */
const PUSH_ORDER: Kind[] = ["setting", "deck", "note", "card", "review", "schedule"];

const SEEN_SQL = `(SELECT json_group_array(reviewed_at) FROM (SELECT reviewed_at FROM review WHERE review.card_id = t.id AND ${ANSWER_SQL} ORDER BY reviewed_at DESC LIMIT ${SEEN}))`;

/** Parents before the decks in them. */
function byDepth<R extends LocalRow>(decks: R[]): R[] {
  const parents = new Map(decks.map((d) => [d.key, d.data?.parent as string | null | undefined]));
  const depth = (key: string, seen = new Set<string>()): number => {
    const parent = parents.get(key);
    return !parent || seen.has(key) ? 0 : 1 + depth(parent, seen.add(key));
  };
  return [...decks].sort((a, b) => depth(a.key) - depth(b.key));
}

/** Sends the changed rows. Gives how many the server refused, because it has a newer version. */
async function push(store: Store, api: SyncApi, signal?: AbortSignal): Promise<number> {
  let refused = 0;
  const encoder = new TextEncoder();
  let rows: PushRow[] = [];
  let sent: { kind: Kind; key: string; n: number }[] = [];
  let bytes = 0;
  const flush = async () => {
    if (rows.length === 0) return;
    signal?.throwIfAborted();
    const { seqs } = await api.push({ format: SYNC_FORMAT, rows }, signal);
    const done = sent.flatMap((row, i) =>
      seqs[i] == null ? [] : [{ sql: "UPDATE sync_row SET base = ?, dirty = (n != ?) WHERE kind = ? AND key = ?", params: [seqs[i]!, row.n, row.kind, row.key] }],
    );
    refused += rows.length - done.length;
    if (done.length > 0) await store.batch(done);
    rows = [];
    sent = [];
    bytes = 0;
  };

  for (const kind of PUSH_ORDER) {
    let after = 0;
    for (;;) {
      // A row that waits to be merged is not sent: what came in may change it.
      const found = await readLocal(
        store,
        kind,
        `s.dirty AND s.rowid > ? AND NOT EXISTS (SELECT 1 FROM sync_waiting w WHERE w.kind = s.kind AND w.key = s.key) ORDER BY s.rowid LIMIT ?`,
        [after, kind === "deck" ? -1 : MAX_PUSH],
        kind === "schedule" ? SEEN_SQL : "",
      );
      if (found.length === 0) break;
      after = found.at(-1)!.at;
      for (const row of kind === "deck" ? byDepth(found) : found) {
        const seen = kind === "schedule" && row.data ? { seen: JSON.parse(row.more as string) as number[] } : null;
        const data: Data | null = row.data && { ...row.data, ...seen };
        const out: PushRow = { kind, key: row.key, base: row.base, changed: row.changed, deleted: row.deleted, data };
        const size = encoder.encode(JSON.stringify(out)).length + 1;
        // A row that is too big for any push stays here.
        if (size > PUSH_BYTES) continue;
        if (rows.length === MAX_PUSH || bytes + size > PUSH_BYTES) await flush();
        rows.push(out);
        sent.push({ kind, key: row.key, n: row.n });
        bytes += size;
      }
      if (kind === "deck") break;
    }
    await flush();
  }
  return refused;
}

const dirtyRows = async (store: Store) => (await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM sync_row WHERE dirty"))[0].n;

/** Gets the files, and says so now and then and at the end, also when it stops half way. */
async function files(store: Store, api: SyncApi, onFiles: () => void, signal?: AbortSignal): Promise<void> {
  let waiting = false;
  let told = Date.now();
  const tell = () => {
    waiting = false;
    told = Date.now();
    onFiles();
  };
  try {
    await fetchMedia(store, api, () => {
      waiting = true;
      if (Date.now() - told >= FILES_EVERY_MS) tell();
    }, signal);
  } finally {
    if (waiting) tell();
  }
}

/** Merges what waits. A local write that comes in makes it start again. False: the writes did not stop. */
async function merge(store: Store, api: SyncApi, all: boolean, { onWrite, maxName }: Hooks, signal?: AbortSignal): Promise<boolean> {
  let full = all;
  for (let tries = 0; tries < TRIES; tries++) {
    signal?.throwIfAborted();
    const before = await readState(store);
    if (!before.enabled) return false;
    try {
      const { content } = await mergeWaiting(store, { full, maxName });
      await onWrite(content);
      return true;
    } catch (e) {
      if (e instanceof NeedsAll) {
        await pull(store, api, true, signal);
        full = true;
      } else if ((await readState(store)).changes === before.changes) throw e;
    }
  }
  return false;
}

/**
 * Syncs once. With sync off, it does nothing. Stopping at any point is safe: the next sync goes on.
 * Throws `SignedOut`, `Offline`, `WrongFormat`, `ServerError`, or the signal's abort error.
 */
export async function sync(store: Store, { api, sendOnly, signal }: SyncOptions, hooks: Hooks): Promise<SyncResult> {
  const result = async () => ({ unsent: await dirtyRows(store) });
  const state = await readState(store);
  if (!state.enabled) return { unsent: 0 };
  const hello = await api.hello(signal);
  if (!hello.user || hello.user.id !== state.user_id) throw new SignedOut();
  if (hello.format !== SYNC_FORMAT) throw new WrongFormat();
  // A new server, or one with less than this device has seen, lost data. Rows that still wait count too.
  const [{ seen }] = await store.all<{ seen: number }>(
    "SELECT MAX(seq, COALESCE((SELECT MAX(base) FROM sync_row), 0), COALESCE((SELECT MAX(seq) FROM sync_waiting), 0)) AS seen FROM sync_state",
  );
  if (hello.server !== state.server || hello.seq < seen) await sendAllAgain(store, hello.server);

  const changed = () => hooks.onWrite(true);
  await sendMedia(store, api, changed, signal);
  // Before the first merge, nothing goes out: a deck that is on the server too would be made twice.
  if (sendOnly) {
    if (!(await readState(store)).first) await push(store, api, signal);
    // Files change no card, so they come in during a review too: the card on screen can need one.
    await files(store, api, hooks.onFiles, signal);
    return result();
  }

  let all = false;
  let refused = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const came = await pull(store, api, all, signal);
    // Refused, and nothing new to see why: get every row.
    if (refused > 0 && came === 0 && !all) {
      await pull(store, api, true, signal);
      all = true;
    }
    if (!(await merge(store, api, all, hooks, signal))) return result();
    all = false;
    await sendMedia(store, api, changed, signal);
    refused = await push(store, api, signal);
    if (refused === 0 && (await dirtyRows(store)) === 0) break;
  }
  await files(store, api, hooks.onFiles, signal);
  return result();
}
