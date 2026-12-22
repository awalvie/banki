import { BrokenFile } from "./errors";
import { utf8 } from "./util";

/**
 * The few protobuf messages in an Anki package are small and flat, so this reads
 * them by hand: no library, no schema. Varint and length-delimited fields are kept;
 * the fixed-size types are skipped. A field that repeats keeps its last value, as
 * protobuf says (except `repeatedBytes`, which wants all of them).
 */
export type Field = { number: number } & (
  | { wire: "varint"; value: number }
  | { wire: "bytes"; value: Uint8Array }
);

const WIRE_VARINT = 0;
const WIRE_FIXED64 = 1;
const WIRE_BYTES = 2;
const WIRE_FIXED32 = 5;
const MAX_VARINT_BYTES = 10;

export function decodeMessage(buf: Uint8Array): Field[] {
  const fields: Field[] = [];
  let pos = 0;

  const skip = (length: number) => {
    if (pos + length > buf.length) throw new BrokenFile("Protobuf data is cut off.");
    pos += length;
  };

  const readVarint = () => {
    let value = 0;
    // Arithmetic, not shifts: bitwise operators cut numbers to 32 bits.
    for (let i = 0, scale = 1; i < MAX_VARINT_BYTES; i++, scale *= 128) {
      const byte = buf[pos++];
      if (byte === undefined) throw new BrokenFile("Protobuf data is cut off.");
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
    throw new BrokenFile("A protobuf number is too long.");
  };

  while (pos < buf.length) {
    const key = readVarint();
    const number = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === WIRE_VARINT) fields.push({ number, wire: "varint", value: readVarint() });
    else if (wire === WIRE_BYTES) {
      const length = readVarint();
      const start = pos;
      skip(length);
      fields.push({ number, wire: "bytes", value: buf.subarray(start, pos) });
    } else if (wire === WIRE_FIXED64) skip(8);
    else if (wire === WIRE_FIXED32) skip(4);
    else throw new BrokenFile(`Protobuf data has an unknown wire type ${wire}.`);
  }
  return fields;
}

const lastOf = (fields: Field[], number: number, wire: Field["wire"]) => {
  for (let i = fields.length - 1; i >= 0; i--) {
    if (fields[i].number === number && fields[i].wire === wire) return fields[i].value;
  }
  return undefined;
};

/**
 * A number field; 0 when it is missing, as in protobuf. Anki keeps 64-bit ids in
 * fields banki does not read, so a big number is an error only when someone asks for it.
 */
export const varintField = (fields: Field[], number: number): number => {
  const value = (lastOf(fields, number, "varint") as number | undefined) ?? 0;
  if (!Number.isSafeInteger(value)) throw new BrokenFile("A protobuf number is too large.");
  return value;
};

/** The bytes of a message or string field, if it is there. */
export const bytesField = (fields: Field[], number: number): Uint8Array | undefined =>
  lastOf(fields, number, "bytes") as Uint8Array | undefined;

/** Every value of a repeated bytes field, in order. */
export const repeatedBytes = (fields: Field[], number: number): Uint8Array[] =>
  fields.flatMap((f) => (f.number === number && f.wire === "bytes" ? [f.value] : []));

/** A string field; empty when it is missing. */
export const textField = (fields: Field[], number: number): string => {
  const bytes = bytesField(fields, number);
  return bytes ? utf8.decode(bytes) : "";
};

/** Field numbers, from Anki's `.proto` files (see docs/research-apkg.md, sections 1, 2 and 9). */
export const META_VERSION = 1;
export const MEDIA_ENTRIES_ENTRY = 1;
export const MEDIA_ENTRY_NAME = 1;
export const DECK_KIND_NORMAL = 1;
export const DECK_KIND_FILTERED = 2;
export const NORMAL_DECK_CONFIG_ID = 1;
export const NORMAL_DECK_NEW_LIMIT = 7;
export const DECK_CONFIG_NEW_PER_DAY = 9;
export const DECK_CONFIG_INSERT_ORDER = 20;
export const DECK_CONFIG_SORT_ORDER = 32;
export const DECK_CONFIG_GATHER_PRIORITY = 34;
export const NOTETYPE_KIND = 1;
export const NOTETYPE_CSS = 3;
export const NOTETYPE_ORIGINAL_STOCK_KIND = 9;
export const TEMPLATE_FRONT = 1;
export const TEMPLATE_BACK = 2;
