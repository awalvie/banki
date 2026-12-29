import fs from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { MAX_PUSH_BYTES, SYNC_FORMAT, type Hello } from "../app/src/engine/sync/wire.ts";
import { jsonBody } from "./body.ts";
import type { Data } from "./db.ts";
import { badRequest, HttpError, signedOut } from "./errors.ts";
import { claimName, deleteLogin, findNames, HASH, mediaFile, putMedia } from "./media.ts";
import { page, push } from "./rows.ts";
import { acceptsGzip, notFound, staticFiles } from "./static.ts";
import { changePassword, confirmLeave, endSession, findSession, limiter, logIn, SESSION_MS, signUp, startSession, type Session, type User } from "./users.ts";

const SMALL_BODY = 64 * 1024;
const COOKIE = "banki_session";
const compress = promisify(gzip);

export type Options = { root: string; /** null: no sync, so there is no API. */ data: Data | null; signup: boolean };

async function send(req: IncomingMessage, res: ServerResponse, status: number, json?: string): Promise<void> {
  // A body that we did not read is thrown away.
  req.resume();
  res.setHeader("Cache-Control", "no-store");
  if (json === undefined) {
    res.writeHead(status);
    res.end();
    return;
  }
  let body: Buffer = Buffer.from(json);
  if (body.length > 1024 && acceptsGzip(req)) {
    body = await compress(body);
    res.setHeader("Content-Encoding", "gzip");
  }
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": body.length });
  res.end(body);
}

const reply = (req: IncomingMessage, res: ServerResponse, status: number, value: unknown) => send(req, res, status, JSON.stringify(value));

/** True when a proxy in front of us says that the person uses https, or the browser says so. */
const secure = (req: IncomingMessage) => String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]!.trim() === "https" || String(req.headers.origin ?? "").startsWith("https://");

function setCookie(req: IncomingMessage, res: ServerResponse, token: string): void {
  const age = token ? SESSION_MS / 1000 : 0;
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure(req) ? "; Secure" : ""}`);
}

const cookie = (req: IncomingMessage) => new RegExp(`(?:^|;)\\s*${COOKIE}=([\\w-]{1,100})\\s*(?:;|$)`).exec(req.headers.cookie ?? "")?.[1];

const PRIVATE = /^(::1$|f[cd]|(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;

/**
 * The address for the limit on tries. A proxy (or Docker) in front of us has a private address, and then
 * the last address in `X-Forwarded-For` is the one that the proxy saw.
 */
function addressOf(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "";
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim();
  return (PRIVATE.test(peer) && forwarded ? forwarded : peer).slice(0, 64);
}

/** Every request that writes comes from banki, and from a page of this server. */
function checkWrite(req: IncomingMessage): void {
  const forbidden = new HttpError(403, "bad-request");
  if (req.headers["x-banki"] !== "1") throw forbidden;
  const origin = req.headers.origin;
  if (origin === undefined) return;
  let host: string;
  let sentTo: string;
  try {
    const url = new URL(origin);
    host = url.host;
    // The same way of writing for both: no default port, small letters.
    sentTo = new URL(`${url.protocol}//${req.headers.host}`).host;
  } catch {
    throw forbidden;
  }
  if (host !== sentTo) throw forbidden;
}

function api(data: Data, signup: boolean) {
  const tries = limiter();

  const hello = (user: User | null): Hello => ({
    banki: 1,
    format: SYNC_FORMAT,
    server: data.server,
    signup,
    user,
    seq: user ? Number(data.db.prepare("SELECT seq FROM user WHERE id = ?").get(user.id)?.seq ?? 0) : 0,
  });

  return async function handle(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<void> {
    if (req.method !== "GET") checkWrite(req);
    const current = (): Session | null => findSession(data, cookie(req));
    const route = `${req.method} ${path}`;

    const session = current();
    if (session?.renew) setCookie(req, res, cookie(req)!);

    const signIn = async (status: number, user: User) => {
      if (session) endSession(data, session.tokenHash);
      setCookie(req, res, startSession(data, user.id));
      await reply(req, res, status, hello(user));
    };

    if (route === "GET hello") return reply(req, res, 200, hello(session?.user ?? null));
    if (route === "POST signup") {
      if (!signup) throw new HttpError(403, "closed");
      return signIn(201, await signUp(data, await jsonBody(req, SMALL_BODY)));
    }
    if (route === "POST login") return signIn(200, await logIn(data, tries, addressOf(req), await jsonBody(req, SMALL_BODY)));

    const media = /^media\/(.*)$/.exec(path)?.[1];
    const hash = media !== undefined && HASH.test(media) ? media : null;
    const known = ["POST logout", "POST password", "POST leave", "GET rows", "POST rows", "POST media/find", "POST media/name"].includes(route) || (hash !== null && (req.method === "GET" || req.method === "PUT"));
    if (!known) return send(req, res, 404, JSON.stringify({ error: "bad-request" }));
    if (!session) throw signedOut();

    /** The login, asked again after a wait: the session can have ended. */
    const userId = (): string => {
      const now = current();
      if (now?.user.id !== session.user.id) throw signedOut();
      return now.user.id;
    };
    /** The body, and then the login that may use it. */
    const body = async (limit: number) => {
      const value = await jsonBody(req, limit);
      return [userId(), value] as const;
    };

    if (hash !== null) {
      if (req.method === "PUT") {
        await putMedia(data, req, hash, userId);
        return send(req, res, 204);
      }
      const file = mediaFile(data, session.user.id, hash);
      if (!file) return send(req, res, 404, JSON.stringify({ error: "bad-request" }));
      // The bytes are from a person: a browser must never run them as a page of this server.
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": file.size,
        "Content-Disposition": "attachment",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      await pipeline(fs.createReadStream(file.path), res);
      return;
    }

    switch (route) {
      case "POST logout":
        endSession(data, session.tokenHash);
        setCookie(req, res, "");
        return send(req, res, 204);
      case "POST password": {
        const [, value] = await body(SMALL_BODY);
        await changePassword(data, tries, addressOf(req), session, value);
        return send(req, res, 204);
      }
      case "POST leave": {
        const [id, value] = await body(SMALL_BODY);
        await confirmLeave(data, tries, addressOf(req), session.user, value);
        deleteLogin(data, id);
        setCookie(req, res, "");
        return send(req, res, 204);
      }
      case "GET rows":
        return send(req, res, 200, page(data, session.user.id, query));
      case "POST rows": {
        const [id, value] = await body(MAX_PUSH_BYTES);
        return reply(req, res, 200, push(data, id, value));
      }
      case "POST media/find": {
        const [id, value] = await body(MAX_PUSH_BYTES);
        return reply(req, res, 200, findNames(data, id, value));
      }
      case "POST media/name": {
        const [id, value] = await body(SMALL_BODY);
        return reply(req, res, 200, claimName(data, id, value));
      }
      default:
        throw badRequest();
    }
  };
}

export function createApp({ root, data, signup }: Options) {
  const files = staticFiles(root);
  const handle = data && api(data, signup);

  return createServer((req, res) => {
    const [url = "", ...rest] = (req.url ?? "").split("?");
    void (async () => {
      if (url === "/api" || url.startsWith("/api/")) {
        if (!handle) return notFound(res);
        await handle(req, res, url.slice("/api/".length), new URLSearchParams(rest.join("?")));
      } else {
        await files(req, res, url);
      }
    })().catch(async (error: unknown) => {
      // The client went away.
      if (res.headersSent || req.socket.destroyed) return void res.destroy();
      if (error instanceof HttpError) return send(req, res, error.status, JSON.stringify({ error: error.code }));
      // No message in the log: it can hold a name or card text.
      console.error("banki: a request failed", (error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name, (error as Error)?.stack?.split("\n").filter((line) => line.startsWith("    at ")).join("\n"));
      res.writeHead(500);
      res.end();
    });
  });
}
