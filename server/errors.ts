import type { ErrorCode } from "../app/src/engine/sync/wire.ts";

/** An answer that is an error: a status and `{ error }`. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = () => new HttpError(400, "bad-request");
export const tooBig = () => new HttpError(413, "too-big");
export const signedOut = () => new HttpError(401, "signed-out");

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
