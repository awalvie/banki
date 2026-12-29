/** The calls of `wire.ts`, as an interface (a test gives its own), and the real one with `fetch`. */
import type { Credentials, ErrorCode, Hello, Page, PasswordChange, Push, Pushed } from "./wire";

export interface SyncApi {
  hello(signal?: AbortSignal): Promise<Hello>;
  signup(who: Credentials): Promise<Hello>;
  login(who: Credentials): Promise<Hello>;
  logout(): Promise<void>;
  password(change: PasswordChange): Promise<void>;
  leave(password: string): Promise<void>;
  rows(after: number, limit: number, signal?: AbortSignal): Promise<Page>;
  push(push: Push, signal?: AbortSignal): Promise<Pushed>;
  findMedia(names: string[], signal?: AbortSignal): Promise<Record<string, string>>;
  claimMedia(name: string, hash: string, signal?: AbortSignal): Promise<string>;
  /** null: the server does not have the bytes. */
  getMedia(hash: string, signal?: AbortSignal): Promise<Uint8Array | null>;
  putMedia(hash: string, bytes: Uint8Array, signal?: AbortSignal): Promise<void>;
}

/** The server answered with an error. `code` is the server's, or null when the answer had none. */
export class ServerError extends Error {
  override name = "ServerError";
  constructor(
    readonly status: number,
    readonly code: ErrorCode | null,
  ) {
    super(`The server answered ${status}${code ? ` (${code})` : ""}.`);
  }
}

/** The session ended, or it is for another login: banki asks for the password again. */
export class SignedOut extends Error {
  override name = "SignedOut";
  constructor() {
    super("You are signed out.");
  }
}

/** The server cannot be reached. */
export class Offline extends Error {
  override name = "Offline";
  constructor() {
    super("banki can't reach the server.");
  }
}

/** The server and this banki do not write the same rows. A reload gets the new banki. */
export class WrongFormat extends Error {
  override name = "WrongFormat";
  constructor() {
    super("Reload banki to sync.");
  }
}

/** A body in gzip, where this platform can make one. */
async function pack(text: string): Promise<{ body: string | Uint8Array<ArrayBuffer>; headers: Record<string, string> }> {
  if (typeof CompressionStream === "undefined") return { body: text, headers: {} };
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return { body: new Uint8Array(await new Response(stream).arrayBuffer()), headers: { "Content-Encoding": "gzip" } };
}

/** `base`: "" in the browser, so every path is relative. The phone app gives the server's address, with a "/" at the end. */
export function fetchApi({ base = "", fetch: request = globalThis.fetch.bind(globalThis) }: { base?: string; fetch?: typeof fetch } = {}): SyncApi {
  const send = async (path: string, init: RequestInit = {}) => {
    const write = init.method !== undefined && init.method !== "GET";
    let response: Response;
    try {
      response = await request(`${base}api/${path}`, { ...init, credentials: "same-origin", cache: "no-store", headers: { ...(write && { "X-Banki": "1" }), ...init.headers } });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw new Offline();
    }
    if (response.ok) return response;
    const code = await response.json().then((body: { error?: ErrorCode }) => body.error ?? null, () => null);
    if (code === "signed-out") throw new SignedOut();
    if (code === "format") throw new WrongFormat();
    throw new ServerError(response.status, code);
  };
  const get = async <T>(path: string, signal?: AbortSignal) => (await (await send(path, { signal })).json()) as T;
  const post = async (path: string, body?: unknown, signal?: AbortSignal) => {
    const packed = body === undefined ? null : await pack(JSON.stringify(body));
    return send(path, { method: "POST", signal, body: packed?.body, headers: packed ? { "Content-Type": "application/json", ...packed.headers } : {} });
  };
  const answer = async <T>(response: Promise<Response>) => (await (await response).json()) as T;
  const nothing = async (response: Promise<Response>) => void (await response);

  return {
    hello: (signal) => get<Hello>("hello", signal),
    signup: (who) => answer<Hello>(post("signup", who)),
    login: (who) => answer<Hello>(post("login", who)),
    logout: () => nothing(post("logout")),
    password: (change) => nothing(post("password", change)),
    leave: (password) => nothing(post("leave", { password })),
    rows: (after, limit, signal) => get<Page>(`rows?after=${after}&limit=${limit}`, signal),
    push: (push, signal) => answer<Pushed>(post("rows", push, signal)),
    findMedia: async (names, signal) => (await answer<{ files: Record<string, string> }>(post("media/find", { names }, signal))).files,
    claimMedia: async (name, hash, signal) => (await answer<{ hash: string }>(post("media/name", { name, hash }, signal))).hash,
    async getMedia(hash, signal) {
      try {
        return new Uint8Array(await (await send(`media/${hash}`, { signal })).arrayBuffer());
      } catch (e) {
        if (e instanceof ServerError && e.status === 404) return null;
        throw e;
      }
    },
    putMedia: (hash, bytes, signal) => nothing(send(`media/${hash}`, { method: "PUT", body: bytes as Uint8Array<ArrayBuffer>, signal, headers: { "Content-Type": "application/octet-stream" } })),
  };
}
