import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { start } from "./testing.ts";

/** A request with the path as it is: `fetch` would tidy `..` away. */
function get(url: string, target: string, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const { hostname, port } = new URL(url);
    const req = http.request({ hostname, port, path: target, headers, method, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("files have their type, no-cache and an ETag", async (t) => {
  const { url, root } = await start(t, { sync: false });
  const types = {
    "a.js": "text/javascript; charset=utf-8",
    "a.css": "text/css; charset=utf-8",
    "a.wasm": "application/wasm",
    "a.woff2": "font/woff2",
    "a.svg": "image/svg+xml",
    "a.png": "image/png",
    "a.json": "application/json",
    "manifest.webmanifest": "application/manifest+json",
    "licences.txt": "text/plain; charset=utf-8",
  };
  fs.mkdirSync(path.join(root, "assets"));
  for (const [name, type] of Object.entries(types)) {
    fs.writeFileSync(path.join(root, "assets", name), name);
    const answer = await get(url, `/assets/${name}?v=1`);
    assert.equal(answer.status, 200, name);
    assert.equal(answer.headers["content-type"], type);
    assert.equal(answer.headers["cache-control"], "no-cache");
    assert.equal(answer.body.toString(), name);
  }
  const page = await get(url, "/");
  assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
  assert.match(page.body.toString(), /<title>banki/);
});

test("304 for the same content, a new ETag for new content", async (t) => {
  const { url, root } = await start(t, { sync: false });
  const first = await get(url, "/");
  const etag = first.headers.etag!;
  const same = await get(url, "/", { "If-None-Match": `"other", W/${etag}` });
  assert.deepEqual([same.status, same.body.length, same.headers.etag, same.headers["cache-control"]], [304, 0, etag, "no-cache"]);
  // The date and the size stay, as after a deploy from the nix store.
  const file = path.join(root, "index.html");
  const text = fs.readFileSync(file, "utf8").replace("banki", "BANKI");
  fs.rmSync(file);
  fs.writeFileSync(file, text);
  fs.utimesSync(file, 1, 1);
  const next = await get(url, "/", { "If-None-Match": etag });
  assert.equal(next.status, 200);
  assert.notEqual(next.headers.etag, etag);
});

test("HTML and JS can be gzipped, HEAD has no body", async (t) => {
  const { url } = await start(t, { sync: false });
  const plain = await get(url, "/");
  const small = await get(url, "/", { "Accept-Encoding": "br, gzip" });
  assert.equal(small.headers["content-encoding"], "gzip");
  assert.equal(small.headers.vary, "Accept-Encoding");
  assert.notEqual(small.headers.etag, plain.headers.etag);
  assert.deepEqual(gunzipSync(small.body), plain.body);
  assert.equal((await get(url, "/", { "Accept-Encoding": "gzip;q=0" })).headers["content-encoding"], undefined);

  const head = await get(url, "/", {}, "HEAD");
  assert.deepEqual([head.status, head.body.length, head.headers["content-length"]], [200, 0, String(plain.body.length)]);
  assert.equal((await get(url, "/", {}, "POST")).status, 405);
});

test("404 for the rest, and no path leaves the folder", async (t) => {
  const { url, root, dir } = await start(t, { sync: false });
  fs.writeFileSync(path.join(dir, "secret.txt"), "secret");
  fs.mkdirSync(path.join(root, "assets"));
  fs.symlinkSync(path.join(dir, "secret.txt"), path.join(root, "link.txt"));
  fs.symlinkSync(dir, path.join(root, "up"));
  const escapes = [
    "/../secret.txt",
    "/assets/../../secret.txt",
    "/%2e%2e/secret.txt",
    "/%2E%2E%2Fsecret.txt",
    "/assets%2f..%2f..%2fsecret.txt",
    "/..%5csecret.txt",
    "/%252e%252e/secret.txt",
    "/link.txt",
    "/up/secret.txt",
    "/index.html%00.txt",
    "/%",
    `/${path.join(dir, "secret.txt")}`,
  ];
  for (const target of [...escapes, "/nothing", "/assets", "/assets/", "/index.html/", "/api/hello"]) {
    const answer = await get(url, target);
    assert.equal(answer.status, 404, target);
    assert.ok(!answer.body.toString().includes("secret"));
  }
});
