/** What a sync reads from the store: the state, and each row as it travels, with what `sync_row` knows of it. */
import type { SqlValue, Store } from "../store";
import type { Kind } from "./wire";

export type Data = Record<string, unknown>;

export type SyncState = {
  enabled: number;
  server: string | null;
  user_id: string | null;
  /** The newest server row that is merged. */
  seq: number;
  /** Goes up with each local change. */
  changes: number;
  /** The first sync of this login on this device is not done. */
  first: number;
  /** Notes came in, so their files may be missing. */
  media: number;
};

export async function readState(store: Store): Promise<SyncState> {
  const [state] = await store.all<SyncState>("SELECT enabled, server, user_id, seq, changes, first, media FROM sync_state");
  return state;
}

export const DECK_COLUMNS = ["name", "emoji", "cover", "new_per_day", "new_mixed", "created_at", "deleted_at", "study_options"];
export const NOTE_COLUMNS = ["kind", "fields", "field_names", "tags", "mod", "source"];
export const CARD_COLUMNS = ["position", "suspended", "flags", "created_at", "anki_id"];
export const SCHEDULE_COLUMN_LIST = ["state", "due", "stability", "difficulty", "reps", "lapses", "step", "last_review", "modified_at"];
export const REVIEW_COLUMNS = ["rating", "duration_ms", "before"];

/** Answers that move a schedule: a rating that counts, a start again, and a card that was known already. */
export const ANSWER_SQL = "((review.rating > 0 AND review.kind != 'cram') OR review.kind IN ('reset', 'known'))";
export const isAnswer = (rating: unknown, kind: string) => (Number(rating) > 0 && kind !== "cram") || kind === "reset" || kind === "known";
/** A schedule travels with the times of its newest answers, this many, so the other side sees which it has. */
export const SEEN = 32;

export const cardKey = (guid: string, ord: number) => `${guid}/${ord}`;

/** Anki's guids can hold "/", so a key is read from its end. */
export function parseCardKey(key: string): { guid: string; ord: number } {
  const at = key.lastIndexOf("/");
  return { guid: key.slice(0, at), ord: Number(key.slice(at + 1)) };
}

export function parseReviewKey(key: string): { card: string; time: number; kind: string } {
  const kindAt = key.lastIndexOf("/");
  const timeAt = key.lastIndexOf("/", kindAt - 1);
  return { card: key.slice(0, timeAt), time: Number(key.slice(timeAt + 1, kindAt)), kind: key.slice(kindAt + 1) };
}

/** The guid that the row of a key belongs to, or null for a deck or a setting. */
export const guidOfKey = (kind: Kind, key: string): string | null =>
  kind === "note" ? key : kind === "card" || kind === "schedule" ? parseCardKey(key).guid : kind === "review" ? parseCardKey(parseReviewKey(key).card).guid : null;

/** One row of `sync_row`, with the data of the row it stands for (null when that is deleted). */
export type LocalRow = {
  kind: Kind;
  key: string;
  localId: number | null;
  base: number;
  changed: number;
  dirty: boolean;
  n: number;
  deleted: boolean;
  /** Of a deleted review: its rating and `before`, as JSON. */
  old: string | null;
  data: Data | null;
};

const columns = (table: string, list: string[]) => list.map((c) => `${table}.${c} AS ${c}`).join(", ");

/** For each kind: the columns of its data, and how to get them from `sync_row s`. */
const SOURCES: Record<Kind, { names: string[]; select: string; join: string }> = {
  setting: { names: ["value"], select: "t.value AS value", join: "setting t ON t.name = s.key" },
  deck: {
    names: ["name", "parent", ...DECK_COLUMNS.slice(1)],
    select: `p.uid AS parent, ${columns("t", DECK_COLUMNS)}`,
    join: "deck t ON t.id = s.local_id LEFT JOIN deck p ON p.id = t.parent_id",
  },
  note: { names: NOTE_COLUMNS, select: columns("t", NOTE_COLUMNS), join: "note t ON t.id = s.local_id" },
  card: { names: ["deck", ...CARD_COLUMNS], select: `d.uid AS deck, ${columns("t", CARD_COLUMNS)}`, join: "card t ON t.id = s.local_id LEFT JOIN deck d ON d.id = t.deck_id" },
  schedule: { names: SCHEDULE_COLUMN_LIST, select: columns("t", SCHEDULE_COLUMN_LIST), join: "card t ON t.id = s.local_id" },
  review: { names: REVIEW_COLUMNS, select: columns("t", REVIEW_COLUMNS), join: "review t ON t.id = s.local_id" },
};

type Read = { key: string; local_id: number | null; base: number; changed: number; dirty: number; n: number; deleted: number; old: string | null; found: number | null; [column: string]: SqlValue };

/** The rows of one kind that `where` picks (SQL on `sync_row s`). `more` is one more column to read. */
export async function readLocal(store: Store, kind: Kind, where: string, params: SqlValue[] = [], more = ""): Promise<(LocalRow & { more: SqlValue; at: number })[]> {
  const { names, select, join } = SOURCES[kind];
  const found = kind === "setting" ? "t.name IS NOT NULL" : "t.id IS NOT NULL";
  const rows = await store.all<Read>(
    `SELECT s.rowid AS at, s.key, s.local_id, s.base, s.changed, s.dirty, s.n, s.deleted, s.old, ${found} AS found, ${select}${more ? `, ${more} AS more` : ""}
     FROM sync_row s LEFT JOIN ${join} WHERE s.kind = '${kind}' AND ${where}`,
    params,
  );
  return rows.map((r) => ({
    kind, key: r.key, localId: r.local_id, base: r.base, changed: r.changed, dirty: !!r.dirty, n: r.n, deleted: !!r.deleted || !r.found, old: r.old,
    data: r.deleted || !r.found ? null : Object.fromEntries(names.map((c) => [c, r[c] ?? null])),
    more: r.more ?? null, at: r.at as number,
  }));
}

/** The data of a row as one text, with the keys in one order. */
export const canonical = (data: Data | null): string => (data === null ? "null" : JSON.stringify(data, Object.keys(data).filter((k) => k !== "seen").sort()));

