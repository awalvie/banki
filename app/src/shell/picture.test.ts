import { describe, expect, it } from "vitest";
import { fit, moves, sniff } from "./picture";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe("a picture file", () => {
  it.each([
    ["png", "\x89PNG\r\n\x1a\n"],
    ["jpg", "\xff\xd8\xff\xe0"],
    ["gif", "GIF89a..."],
    ["webp", "RIFF\0\0\0\0WEBPVP8 "],
    ["avif", "\0\0\0\x20ftypavif"],
    ["svg", '<?xml version="1.0"?>\n<!-- a flag -->\n<svg xmlns="http://www.w3.org/2000/svg">'],
  ])("is known as %s by its first bytes", (ext, start) => {
    expect(sniff(bytes(start))).toBe(ext);
  });

  it.each(["Norwegian,English\nhus,house", "<html><svg></svg></html>", "%PDF-1.7", ""])("is not one: %j", (text) => {
    expect(sniff(bytes(text))).toBeNull();
  });

  it("is kept whole when it moves", () => {
    expect(moves("gif", bytes("GIF89a"))).toBe(true);
    expect(moves("png", bytes("\x89PNG....acTL...."))).toBe(true);
    expect(moves("webp", bytes("RIFF....WEBPVP8X........ANIM"))).toBe(true);
    expect(moves("png", bytes("\x89PNG....IDAT"))).toBe(false);
    expect(moves("jpg", bytes("acTL ANIM"))).toBe(false);
  });

  it("is drawn with a longest edge of 1600 at most", () => {
    expect(fit(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fit(900, 3200)).toEqual({ width: 450, height: 1600 });
    expect(fit(640, 480)).toEqual({ width: 640, height: 480 });
  });
});
