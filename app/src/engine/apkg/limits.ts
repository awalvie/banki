import { Decompress } from "fzstd";
import { BrokenFile, TooLarge } from "./errors";

/** The most data one package may unpack to, zip entries and zstd output together. */
export const MAX_INFLATED_BYTES = 1024 ** 3;

/** Counts the bytes a read unpacks and stops the read at the limit. */
export class Budget {
  #left: number;

  constructor(limit = MAX_INFLATED_BYTES) {
    this.#left = limit;
  }

  spend(bytes: number): void {
    this.#left -= bytes;
    if (this.#left < 0) throw new TooLarge("The package is too large to read.");
  }
}

/** Unpacks zstd data, and stops as soon as the output goes over the budget. */
export function inflateZstd(data: Uint8Array, budget: Budget): Uint8Array {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const stream = new Decompress((chunk) => {
      budget.spend(chunk.length);
      // The decoder may reuse its buffer, so keep a copy.
      chunks.push(chunk.slice());
      size += chunk.length;
    });
    stream.push(data, true);
  } catch (cause) {
    if (cause instanceof TooLarge) throw cause;
    throw new BrokenFile("Compressed data is damaged.", { cause });
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
