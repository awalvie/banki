/*
 * What a device and the server say to each other (ADR 0018). The server imports this file too, so it holds types and
 * plain constants only: no other imports, and nothing that Node cannot strip (no enums).
 *
 * Every path is under `api/`. A request that writes has the header `X-Banki: 1`. Bodies are JSON, except media bytes.
 * A request body can be gzip (`Content-Encoding: gzip`). An error is a status and `{ error: ErrorCode }`.
 *
 *   GET    hello                      → Hello
 *   POST   signup    Credentials      → Hello        201. `closed` 403, `taken` 409, `bad-name` / `bad-password` 400
 *   POST   login     Credentials      → Hello        `wrong` 401, `slow-down` 429
 *   POST   logout                     → 204          ends this session
 *   POST   password  PasswordChange   → 204          `wrong` 401, `bad-password` 400. Ends the other sessions
 *   POST   leave     { password }     → 204          deletes the login and its decks. `wrong` 401
 *   GET    rows?after=SEQ&limit=N     → Page         rows with a greater seq, lowest first
 *   POST   rows      Push             → Pushed       `too-big` 413, `format` 409
 *   POST   media/find { names }       → { files: Record<name, sha256> }   the names that the server has
 *   POST   media/name { name, hash }  → { hash }     claims a name. The answer is the hash that holds it, maybe another one
 *   GET    media/HASH                 → bytes        404 when it is not there
 *   PUT    media/HASH bytes           → 204          `bad-hash` 400 when the bytes have another SHA-256
 *
 * With no session, every path after `login` gives 401 `signed-out`.
 */

/** Goes up when an older device can no longer read the rows. */
export const SYNC_FORMAT = 1;

export const MAX_PAGE = 2000;
/** The most rows, and the most bytes before gzip, in one push. */
export const MAX_PUSH = 2000;
export const MAX_PUSH_BYTES = 16 * 1024 * 1024;
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
export const MIN_PASSWORD = 8;
export const MAX_NAME_LENGTH = 40;

export const KINDS = ["setting", "deck", "note", "card", "schedule", "review"] as const;
export type Kind = (typeof KINDS)[number];

export type ErrorCode = "closed" | "taken" | "bad-name" | "bad-password" | "wrong" | "slow-down" | "signed-out" | "too-big" | "format" | "bad-hash" | "bad-request";

export type Credentials = { name: string; password: string };
export type PasswordChange = { old: string; new: string };

/** `server` is made once with the data folder. `seq` is the newest row of this login, 0 for none. */
export type Hello = { banki: 1; format: number; server: string; signup: boolean; user: { id: string; name: string } | null; seq: number };

/** The newest version of one row. `data` is null for a deleted row. */
export type Row = { kind: Kind; key: string; seq: number; /** The device's time of the change, UTC ms. */ changed: number; deleted: boolean; data: Record<string, unknown> | null };

export type Page = { rows: Row[]; /** Ask again after the last row. */ more: boolean };

/** `base` is the `seq` the change was made from, 0 for a row the device never got. */
export type PushRow = Omit<Row, "seq"> & { base: number };
export type Push = { format: number; rows: PushRow[] };

/**
 * One answer for each row, in order: its new `seq`, or null when the server has a newer version than `base`.
 * A row that is the same as the newest version, but for `base`, gets the `seq` of that version: a push can be sent twice.
 */
export type Pushed = { seqs: (number | null)[] };
