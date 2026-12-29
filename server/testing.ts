// Helpers for the tests: a server on a free port with a temporary data folder, and a client with a cookie.
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { SYNC_FORMAT, type PushRow } from "../app/src/engine/sync/wire.ts";
import { openData } from "./db.ts";
import { createApp } from "./http.ts";

export function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "banki-server-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function webRoot(dir: string): string {
  const root = path.join(dir, "web");
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, "index.html"), "<!doctype html><title>banki</title>");
  return root;
}

export async function start(t: TestContext, { sync = true, signup = true } = {}) {
  const dir = folder(t);
  const root = webRoot(dir);
  const data = sync ? openData(path.join(dir, "data")) : null;
  const server = createApp({ root, data, signup });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    data?.db.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { dir, root, data: data!, url, client: () => client(url) };
}

type Send = { method?: string; json?: unknown; body?: Uint8Array | string; headers?: Record<string, string> };

export function client(url: string) {
  let cookie = "";
  /** A request as banki sends it: with the header that a write needs, and the cookie. */
  async function send(route: string, { method, json, body, headers = {} }: Send = {}) {
    const response = await fetch(`${url}/api/${route}`, {
      method: method ?? (json === undefined && body === undefined ? "GET" : "POST"),
      headers: { "X-Banki": "1", ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: (json === undefined ? body : JSON.stringify(json)) as RequestInit["body"],
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!.endsWith("=") ? "" : set.split(";")[0]!;
    const bytes = Buffer.from(await response.arrayBuffer());
    const isJson = response.headers.get("content-type") === "application/json";
    return { status: response.status, headers: response.headers, bytes, body: isJson ? JSON.parse(bytes.toString()) : null, set };
  }
  return {
    send,
    get cookie() {
      return cookie;
    },
    set cookie(value: string) {
      cookie = value;
    },
    signUp: (name: string, password = "a good password") => send("signup", { json: { name, password } }),
    logIn: (name: string, password = "a good password") => send("login", { json: { name, password } }),
    push: (rows: PushRow[]) => send("rows", { json: { format: SYNC_FORMAT, rows } }),
    async putMedia(bytes: Uint8Array) {
      const hash = sha256(bytes);
      return { hash, ...(await send(`media/${hash}`, { method: "PUT", body: bytes })) };
    },
  };
}

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

export const note = (key: string, base = 0, more: Partial<PushRow> = {}): PushRow => ({ kind: "note", key, changed: 1000, deleted: false, data: { fields: ["front", "back"] }, base, ...more });
