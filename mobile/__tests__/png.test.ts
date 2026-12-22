import { zlibSync } from "fflate";
import { pngSeeThrough } from "../src/png";

const chunk = (type: string, body: number[]) => [0, 0, body.length >> 8, body.length & 255, ...[...type].map((c) => c.charCodeAt(0)), ...body, 0, 0, 0, 0];
/** An 8 bit PNG from its filtered lines. The reader does not check the sums, so they are left 0. */
const png = (width: number, color: number, lines: number[][], extra: number[] = []) =>
  Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [0, 0, 0, width, 0, 0, 0, lines.length, 8, color, 0, 0, 0]), ...extra, ...chunk("IDAT", [...zlibSync(Uint8Array.from(lines.flat()))]), ...chunk("IEND", [])]);

it("finds no see-through part in a solid picture, with every line filter", () => {
  // RGBA 2 wide. None, Sub, Up, Average, Paeth: each gives alpha 255 in both pixels.
  const lines = [
    [0, 10, 20, 30, 255, 40, 50, 60, 255],
    [1, 10, 20, 30, 255, 1, 1, 1, 0],
    [2, 0, 0, 0, 0, 0, 0, 0, 0],
    [3, 5, 10, 15, 128, 0, 0, 0, 0],
    [4, 0, 0, 0, 0, 0, 0, 0, 0],
  ];
  expect(pngSeeThrough(png(2, 6, lines))).toBe(false);
});

it("finds one see-through pixel", () => {
  expect(pngSeeThrough(png(2, 6, [[0, 1, 2, 3, 255, 1, 2, 3, 254]]))).toBe(true);
  expect(pngSeeThrough(png(2, 4, [[0, 9, 255, 9, 0]]))).toBe(true);
});

it("takes a picture without alpha as solid, unless it names a clear colour", () => {
  expect(pngSeeThrough(png(1, 2, [[0, 1, 2, 3]]))).toBe(false);
  expect(pngSeeThrough(png(1, 2, [[0, 1, 2, 3]], chunk("tRNS", [0, 1, 0, 2, 0, 3])))).toBe(true);
});
