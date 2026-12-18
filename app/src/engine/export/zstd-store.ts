/**
 * A zstd frame made of raw (uncompressed) blocks. It is a valid frame, so any zstd reader takes it,
 * Anki's included, and the writer needs no compressor. Anki's own export only needs the file to be
 * zstd (`rslib/src/import_export/package/meta.rs` `zstd_compressed()`), not small.
 * Layout: RFC 8878 sections 3.1.1 (frame), 3.1.1.1.1 (header descriptor), 3.1.1.2.3 (block header).
 */
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
/** No dictionary, no checksum, no content size, not a single segment: one window byte follows. */
const HEADER_DESCRIPTOR = 0x00;
/** Window of 2^(10+7) = 128 KiB, the biggest block a frame may hold. */
const WINDOW_DESCRIPTOR = 7 << 3;
const BLOCK_MAX = 128 * 1024;
const BLOCK_RAW = 0;

export function zstdStore(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / BLOCK_MAX));
  const out = new Uint8Array(MAGIC.length + 2 + data.length + blocks * 3);
  out.set(MAGIC);
  let at = MAGIC.length;
  out[at++] = HEADER_DESCRIPTOR;
  out[at++] = WINDOW_DESCRIPTOR;
  for (let i = 0; i < blocks; i++) {
    const chunk = data.subarray(i * BLOCK_MAX, (i + 1) * BLOCK_MAX);
    const last = i === blocks - 1 ? 1 : 0;
    const header = last | (BLOCK_RAW << 1) | (chunk.length << 3);
    out[at++] = header & 0xff;
    out[at++] = (header >> 8) & 0xff;
    out[at++] = (header >> 16) & 0xff;
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
