/**
 * The few protobuf messages in an Anki package are small and flat, so this reads
 * them by hand: no library, no schema. Only the two wire types Anki uses
 * (varint and length-delimited) are handled; the fixed-size types are skipped.
 */
export type Field = { number: number } & (
  | { wire: "varint"; value: number }
  | { wire: "bytes"; value: Uint8Array }
);

export function decodeMessage(buf: Uint8Array): Field[] {
  const fields: Field[] = [];
  let pos = 0;

  const readVarint = () => {
    let value = 0;
    // Arithmetic, not shifts: bitwise operators cut numbers to 32 bits.
    for (let scale = 1; ; scale *= 128) {
      const byte = buf[pos++];
      if (byte === undefined) throw new Error("protobuf: cut off in a varint");
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
  };

  while (pos < buf.length) {
    const key = readVarint();
    const number = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === 0) fields.push({ number, wire: "varint", value: readVarint() });
    else if (wire === 2) {
      const length = readVarint();
      if (pos + length > buf.length) throw new Error("protobuf: cut off in a field");
      fields.push({ number, wire: "bytes", value: buf.subarray(pos, pos + length) });
      pos += length;
    } else if (wire === 1) pos += 8;
    else if (wire === 5) pos += 4;
    else throw new Error(`protobuf: unknown wire type ${wire}`);
  }
  return fields;
}

/** A number field; 0 when it is missing, as in protobuf. */
export const varintField = (fields: Field[], number: number): number => {
  const field = fields.find((f) => f.number === number && f.wire === "varint");
  return field ? (field.value as number) : 0;
};

/** The bytes of a message or string field, if it is there. */
export const bytesField = (fields: Field[], number: number): Uint8Array | undefined => {
  const field = fields.find((f) => f.number === number && f.wire === "bytes");
  return field ? (field.value as Uint8Array) : undefined;
};

/** Every value of a repeated bytes field, in order. */
export const repeatedBytes = (fields: Field[], number: number): Uint8Array[] =>
  fields.flatMap((f) => (f.number === number && f.wire === "bytes" ? [f.value as Uint8Array] : []));

const utf8 = new TextDecoder();

/** A string field; empty when it is missing. */
export const textField = (fields: Field[], number: number): string => {
  const bytes = bytesField(fields, number);
  return bytes ? utf8.decode(bytes) : "";
};
