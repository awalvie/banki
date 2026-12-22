import { unzlibSync } from "fflate";

// A phone app cannot read the pixels of a picture. It can read the PNG that the picture is saved as.
// https://www.w3.org/TR/png-3/

const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

/** Has this PNG (not interlaced, 8 or 16 bits a sample) a see-through part? */
export function pngSeeThrough(png: Uint8Array): boolean {
  let width = 0, height = 0, depth = 8, color = 0, clearColor = false;
  const data: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = u32(png, at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") [width, height, depth, color] = [u32(body, 0), u32(body, 4), body[8]!, body[9]!];
    else if (type === "tRNS") clearColor = true;
    else if (type === "IDAT") data.push(body);
    at += length + 12;
  }
  // Only gray (4) and colour (6) with alpha say it pixel by pixel.
  if (color !== 4 && color !== 6) return clearColor;
  const packed = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  data.reduce((at, d) => (packed.set(d, at), at + d.length), 0);
  const raw = unzlibSync(packed);
  const sample = depth / 8;
  const pixel = (color === 6 ? 4 : 2) * sample;
  const stride = width * pixel;
  const line = new Uint8Array(stride);
  const up = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1);
    const filter = raw[from]!;
    for (let i = 0; i < stride; i++) {
      const a = i >= pixel ? line[i - pixel]! : 0;
      const b = up[i]!;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = b;
      else if (filter === 3) guess = (a + b) >> 1;
      else if (filter === 4) {
        const c = i >= pixel ? up[i - pixel]! : 0;
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = raw[from + 1 + i]! + guess;
    }
    for (let i = pixel - sample; i < stride; i += pixel) if (line[i]! < 255) return true;
    up.set(line);
  }
  return false;
}
