/** A server in memory that follows `engine/sync/wire.ts`, and devices that sync with it. */
import { createEngine, type Engine } from "../engine/engine";
import { makeImporter } from "../engine/import/import-apkg";
import type { Store } from "../engine/store";
import { Offline, ServerError, type SyncApi } from "../engine/sync/api";
import { MAX_PAGE, MAX_PUSH, MAX_PUSH_BYTES, SYNC_FORMAT, type Hello, type Row } from "../engine/sync/wire";
import { memoryStore, openFile, testBackup, testExporter } from "./memory-store";

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export class Server {
  id = "server-1";
  seq = 0;
  rows = new Map<string, Row>();
  files = new Map<string, Uint8Array>();
  names = new Map<string, string>();
  /** Counts the rows that devices sent. */
  received = 0;

  /** The server loses its data folder. */
  wipe() {
    this.id = `${this.id}-new`;
    this.seq = 0;
    this.rows.clear();
    this.files.clear();
    this.names.clear();
  }

  /** The data folder as it is now, to put back later. */
  copyData() {
    return { seq: this.seq, rows: new Map(this.rows), files: new Map(this.files), names: new Map(this.names) };
  }

  /** An older copy of the data folder is put back. The id stays. */
  putBack(copied: ReturnType<Server["copyData"]>) {
    this.seq = copied.seq;
    this.rows = new Map(copied.rows);
    this.files = new Map(copied.files);
    this.names = new Map(copied.names);
  }

  /** `fail`: makes a call fail, before the server takes the request or after. */
  api({ user = "u1", fail = () => null as "before" | "after" | null, pageSize = MAX_PAGE } = {}): SyncApi {
    const call = async <T>(work: () => T): Promise<T> => {
      const how = fail();
      if (how === "before") throw new Offline();
      const out = work();
      if (how === "after") throw new Offline();
      return out;
    };
    const hello = (): Hello => ({ banki: 1, format: SYNC_FORMAT, server: this.id, signup: true, user: { id: user, name: user }, seq: this.seq });
    return {
      hello: () => call(hello),
      signup: () => call(hello),
      login: () => call(hello),
      logout: () => call(() => {}),
      password: () => call(() => {}),
      leave: () => call(() => {}),
      rows: (after, limit) =>
        call(() => {
          const newer = [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq);
          const size = Math.min(limit, pageSize);
          return copy({ rows: newer.slice(0, size), more: newer.length > size });
        }),
      push: (push) =>
        call(() => {
          if (push.format !== SYNC_FORMAT) throw new ServerError(409, "format");
          if (push.rows.length > MAX_PUSH || new TextEncoder().encode(JSON.stringify(push)).length > MAX_PUSH_BYTES) throw new ServerError(413, "too-big");
          this.received += push.rows.length;
          return {
            seqs: copy(push.rows).map(({ base, ...row }) => {
              const key = `${row.kind} ${row.key}`;
              const here = this.rows.get(key);
              if (here && JSON.stringify([here.changed, here.deleted, here.data]) === JSON.stringify([row.changed, row.deleted, row.data])) return here.seq;
              if ((here?.seq ?? 0) !== base) return null;
              this.rows.set(key, { ...row, seq: ++this.seq });
              return this.seq;
            }),
          };
        }),
      findMedia: (names) => call(() => Object.fromEntries(names.flatMap((n) => (this.names.has(n) ? [[n, this.names.get(n)!]] : [])))),
      claimMedia: (name, hash) =>
        call(() => {
          if (!this.names.has(name)) this.names.set(name, hash);
          return this.names.get(name)!;
        }),
      getMedia: (hash) => call(() => this.files.get(hash)?.slice() ?? null),
      putMedia: (hash, bytes) => call(() => void this.files.set(hash, bytes.slice())),
    };
  }
}

export const START = Date.UTC(2026, 11, 1, 9);

/** One device: its store, its engine and its clock, which can differ from the others'. */
export class Device {
  private constructor(
    public store: Store,
    public engine: Engine,
    readonly clock: { time: number; skew: number; now(): number },
  ) {}

  static async make(skew = 0): Promise<Device> {
    const store = await memoryStore();
    const clock = { time: START, skew, now: () => clock.time + clock.skew };
    const device = new Device(store, await start(store, clock), clock);
    await device.tick();
    return device;
  }

  /** Move to this time. The triggers take the device's clock too. */
  async tick(time = this.clock.time) {
    this.clock.time = time;
    await this.store.run("UPDATE sync_state SET skew = ?", [this.clock.now() - Date.now()]);
  }

  /** banki starts again on the same data: decks past their Undo time go. */
  async restart() {
    await this.tick();
    this.engine = await start(this.store, this.clock);
  }

  async signIn(server: Server, user = "u1") {
    await this.engine.syncOn(user, server.id);
  }

  async sync(server: Server, options: Parameters<Server["api"]>[0] & { sendOnly?: boolean } = {}) {
    await this.tick();
    return this.engine.sync({ api: server.api(options), sendOnly: options.sendOnly });
  }
}

const start = (store: Store, clock: { now(): number }) =>
  createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });

/** Every row that travels, as text, in one order: from a device. */
export async function rowsOf(store: Store): Promise<string[]> {
  const list = async (kind: string, sql: string) => (await store.all(sql)).map((r) => `${kind} ${JSON.stringify(r, Object.keys(r).sort())}`);
  const card = "FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id";
  return [
    ...(await list("setting", "SELECT name AS key, value FROM setting")),
    ...(await list("deck", "SELECT deck.uid AS key, deck.name, p.uid AS parent, deck.emoji, deck.cover, deck.new_per_day, deck.new_mixed, deck.created_at, deck.deleted_at, deck.study_options FROM deck LEFT JOIN deck p ON p.id = deck.parent_id")),
    ...(await list("note", "SELECT guid AS key, kind, fields, field_names, tags, mod, source FROM note")),
    ...(await list("card", `SELECT note.guid || '/' || card.ord AS key, deck.uid AS deck, card.position, card.suspended, card.flags, card.created_at, card.anki_id ${card}`)),
    ...(await list("schedule", `SELECT note.guid || '/' || card.ord AS key, state, due, stability, difficulty, reps, lapses, step, last_review, modified_at ${card}`)),
    ...(await list("review", "SELECT note.guid || '/' || card.ord || '/' || review.reviewed_at || '/' || review.kind AS key, rating, duration_ms, before FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id")),
  ].sort();
}

/** The same from the server: its rows that are not deleted. */
export const serverRows = (server: Server): string[] =>
  [...server.rows.values()]
    .filter((r) => !r.deleted)
    .map((r) => {
      const data: Record<string, unknown> = { ...r.data, key: r.key };
      delete data.seen;
      return `${r.kind} ${JSON.stringify(data, Object.keys(data).sort())}`;
    })
    .sort();

/** Things that must hold on every device at all times. Gives what is wrong. */
export async function broken(store: Store): Promise<string[]> {
  const wrong: string[] = [];
  const check = async (what: string, sql: string) => {
    for (const row of await store.all(sql)) wrong.push(`${what}: ${JSON.stringify(row)}`);
  };
  await check("foreign key", "PRAGMA foreign_key_check");
  await check("note with no card", "SELECT guid FROM note WHERE NOT EXISTS (SELECT 1 FROM card WHERE note_id = note.id)");
  if ((await store.all("SELECT 1 FROM sync_state WHERE enabled")).length === 0) return wrong;
  await check("writing", "SELECT 1 FROM sync_state WHERE writing OR delete_at IS NOT NULL");
  for (const [kind, table] of [["deck", "deck"], ["note", "note"], ["card", "card"], ["schedule", "card"], ["review", "review"]]) {
    await check(`${kind} with no mark`, `SELECT id FROM ${table} WHERE NOT EXISTS (SELECT 1 FROM sync_row s WHERE s.kind = '${kind}' AND s.local_id = ${table}.id AND NOT s.deleted)`);
    await check(`${kind} mark with no row`, `SELECT key FROM sync_row s WHERE kind = '${kind}' AND (deleted != (local_id IS NULL) OR (local_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${table} WHERE id = s.local_id)))`);
    await check(`${kind} marked twice`, `SELECT local_id FROM sync_row WHERE kind = '${kind}' AND local_id IS NOT NULL GROUP BY local_id HAVING COUNT(*) > 1`);
  }
  await check("note key", "SELECT key FROM sync_row s JOIN note ON note.id = s.local_id WHERE s.kind = 'note' AND note.guid != s.key");
  await check("card key", "SELECT key FROM sync_row s JOIN card ON card.id = s.local_id JOIN note ON note.id = card.note_id WHERE s.kind IN ('card', 'schedule') AND note.guid || '/' || card.ord != s.key");
  return wrong;
}
