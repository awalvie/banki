/** The writing side of `../apkg/protobuf.ts`: just enough for the small messages of a package. Fields with their default value are left out, as protobuf does. */
const enc = new TextEncoder();

const varint = (value: number): number[] => {
  const out: number[] = [];
  // Arithmetic, not shifts: bitwise operators cut numbers to 32 bits.
  for (; value >= 0x80; value = Math.floor(value / 128)) out.push((value % 128) | 0x80);
  out.push(value);
  return out;
};

export type Part = number[];

export const uintField = (number: number, value: number): Part => (value === 0 ? [] : [...varint(number * 8), ...varint(value)]);
/** An `optional` number is written also when it is 0. */
export const optionalUintField = (number: number, value: number): Part => [...varint(number * 8), ...varint(value)];
export const bytesField = (number: number, value: Uint8Array | Part): Part =>
  value.length === 0 ? [] : [...varint(number * 8 + 2), ...varint(value.length), ...value];
export const textField = (number: number, value: string): Part => bytesField(number, enc.encode(value));
/** A message field is written even when empty: an empty message is not the same as no message. */
export const messageField = (number: number, value: Part): Part => [...varint(number * 8 + 2), ...varint(value.length), ...value];

export const message = (...parts: Part[]): Uint8Array => Uint8Array.from(parts.flat());
