import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { badRequest, tooBig } from "./errors.ts";

/**
 * The bytes of a request body, after gunzip. Stops with 413 as soon as they are more than `limit`,
 * so a small gzip body cannot fill the memory. The request stays open, so it can still get an answer.
 */
export async function* bodyChunks(req: IncomingMessage, limit: number): AsyncGenerator<Buffer> {
  const encoding = req.headers["content-encoding"] ?? "identity";
  if (encoding !== "identity" && encoding !== "gzip") throw badRequest();
  if (Number(req.headers["content-length"] ?? 0) > limit) throw tooBig();

  async function* sent(): AsyncGenerator<Buffer> {
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += (chunk as Buffer).length;
      // gzip can make bytes that do not compress a little longer.
      if (size > limit + limit / 1000 + 1024) throw tooBig();
      yield chunk as Buffer;
    }
  }

  let source: AsyncIterable<Buffer> = sent();
  if (encoding === "gzip") {
    const input = Readable.from(source);
    const gunzip = createGunzip();
    input.on("error", (error) => gunzip.destroy(error));
    source = input.pipe(gunzip);
  }
  let size = 0;
  try {
    for await (const chunk of source) {
      size += chunk.length;
      if (size > limit) throw tooBig();
      yield chunk;
    }
  } catch (error) {
    // zlib errors: the body is not gzip.
    if ((error as NodeJS.ErrnoException).code?.startsWith("Z_")) throw badRequest();
    throw error;
  }
}

export async function jsonBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of bodyChunks(req, limit)) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw badRequest();
  }
}
