import { createHash } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
};
const COMPRESSED = new Set([".html", ".js"]);

type File = { stamp: string; body: Buffer; gzipped: Buffer | null; hash: string };

const compress = promisify(gzip);

export const acceptsGzip = (req: IncomingMessage) => /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(String(req.headers["accept-encoding"] ?? ""));

export function notFound(res: ServerResponse): void {
  res.writeHead(404, { "Cache-Control": "no-cache" });
  res.end();
}

/** Serves the files of one folder. The ETag comes from the content: store files all date from 1970. */
export function staticFiles(folder: string) {
  const root = fs.realpathSync(folder);
  const cache = new Map<string, File>();

  /** The real file for a path of a URL, only when it is in the folder. */
  function resolve(url: string): string | null {
    let name: string;
    try {
      name = decodeURIComponent(url);
    } catch {
      return null;
    }
    if (!name.startsWith("/") || name.includes("\0") || name.includes("\\") || name.split("/").includes("..")) return null;
    if (name === "/") name = "/index.html";
    else if (name.endsWith("/")) return null;
    try {
      // `realpath` follows links, so a link that points out of the folder is seen here.
      const file = fs.realpathSync(path.join(root, name));
      return file.startsWith(root + path.sep) && fs.statSync(file).isFile() ? file : null;
    } catch {
      return null;
    }
  }

  async function read(file: string): Promise<File> {
    const { size, mtimeMs, ino } = await fs.promises.stat(file);
    const stamp = `${size} ${mtimeMs} ${ino}`;
    const kept = cache.get(file);
    if (kept?.stamp === stamp) return kept;
    const body = await fs.promises.readFile(file);
    const made = {
      stamp,
      body,
      gzipped: COMPRESSED.has(path.extname(file)) ? await compress(body) : null,
      hash: createHash("sha256").update(body).digest("base64url").slice(0, 27),
    };
    cache.set(file, made);
    return made;
  }

  return async function serve(req: IncomingMessage, res: ServerResponse, url: string): Promise<void> {
    const file = resolve(url);
    if (!file) return notFound(res);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }
    const { body, gzipped, hash } = await read(file);
    const small = gzipped !== null && acceptsGzip(req);
    const etag = small ? `"${hash}-gz"` : `"${hash}"`;
    const headers: Record<string, string | number> = { "Cache-Control": "no-cache", ETag: etag };
    if (gzipped) headers.Vary = "Accept-Encoding";
    const known = String(req.headers["if-none-match"] ?? "").split(",");
    if (known.some((tag) => tag.trim().replace(/^W\//, "") === etag || tag.trim() === "*")) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const sent = small ? gzipped : body;
    headers["Content-Type"] = TYPES[path.extname(file)] ?? "application/octet-stream";
    headers["Content-Length"] = sent.length;
    if (small) headers["Content-Encoding"] = "gzip";
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : sent);
  };
}
