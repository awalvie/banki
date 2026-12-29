/* The words of sync and logins. */
import { Offline, ServerError, SignedOut, WrongFormat } from "../engine/sync/api";
import { OtherLogin } from "../engine/sync/state";
import { MIN_PASSWORD, type ErrorCode } from "../engine/sync/wire";
import { formatCount } from "./format";
import { NoBackup } from "./sync-steps";
import type { Problem, TimerState } from "./sync-timing";

export const CODE_LINE: Record<ErrorCode, string> = {
  closed: "New logins are off.",
  taken: "That name is taken.",
  "bad-name": "Pick another name.",
  "bad-password": `${MIN_PASSWORD} characters or more.`,
  wrong: "Wrong name or password.",
  "slow-down": "Too many tries. Wait 15 minutes.",
  "signed-out": "Sign in again.",
  "too-big": "Too big to send.",
  format: "Reload banki.",
  "bad-hash": "That didn't work.",
  "bad-request": "That didn't work.",
};

export const OFFLINE_LINE = "No connection.";

/** One short line for a failed step. `signedIn`: the name is not in question, so only the password can be wrong. */
export function errorLine(e: unknown, signedIn = false): string {
  if (e instanceof Offline) return OFFLINE_LINE;
  if (e instanceof OtherLogin) return "Sign out first.";
  if (e instanceof NoBackup) return "No backup, so not signed in.";
  if (e instanceof SignedOut) return CODE_LINE["signed-out"];
  if (e instanceof WrongFormat) return CODE_LINE.format;
  if (e instanceof ServerError && e.code) return signedIn && e.code === "wrong" ? "Wrong password." : CODE_LINE[e.code];
  return "That didn't work.";
}

export type Mark = "ok" | "waiting" | "off" | "ended";

const PROBLEM: Record<Problem, string> = { offline: "No connection", failed: "Sync failed", "signed-out": "Signed out", reload: "Reload to sync" };

const clock = (ms: number, now: number) => {
  const sameDay = new Date(ms).toDateString() === new Date(now).toDateString();
  return new Date(ms).toLocaleString("en-GB", { ...(!sameDay && { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit", hour12: false });
};

export const toSend = (n: number) => `${formatCount(n)} to send`;

/** How sync stands, in a few words and as a mark. */
export function syncState({ problem, syncedAt }: TimerState, unsent: number, now = Date.now()): { mark: Mark; words: string } {
  if (problem) return { mark: problem === "signed-out" ? "ended" : "off", words: PROBLEM[problem] };
  if (unsent > 0) return { mark: "waiting", words: toSend(unsent) };
  if (syncedAt === null) return { mark: "waiting", words: "Syncing…" };
  return { mark: "ok", words: `Synced ${clock(syncedAt, now)}` };
}
