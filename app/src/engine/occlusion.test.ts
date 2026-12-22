import { describe, expect, it } from "vitest";
import { cardNumbers, display, faceShapes, freeNumber, hidesAll, parseShape, placeMask, readMasks, rectMask, setHideAll, writeMasks } from "./occlusion";

const rect = (n: string, more = "") => `{{c${n}::image-occlusion:rect:left=.1:top=.2:width=.3:height=.4${more}}}`;

describe("shapes", () => {
  it("reads a rectangle, an ellipse and a polygon", () => {
    expect(parseShape("rect:left=.1:top=.2:width=.3:height=.4")).toEqual({ kind: "rect", left: 0.1, top: 0.2, width: 0.3, height: 0.4, angle: 0 });
    expect(parseShape("ellipse:left=.1:top=.2:rx=.05:ry=.1:angle=2500")).toEqual({ kind: "ellipse", left: 0.1, top: 0.2, rx: 0.05, ry: 0.1, angle: 90 });
  });

  it("moves the points of a polygon so their top left is at left, top", () => {
    const shape = parseShape("polygon:left=.5:top=.5:points=.1,.1 .3,.1 .2,.4");
    expect(shape?.kind === "polygon" && shape.points.map((p) => p.map((n) => Number(n.toFixed(4))))).toEqual([[0.5, 0.5], [0.7, 0.5], [0.6, 0.8]]);
  });

  it("reads the letters of a text, with its colons and backslashes", () => {
    expect(parseShape("text:left=.1:top=.2:text=a\\:b\\\\c:scale=2:fs=.04")).toMatchObject({ kind: "text", text: "a:b\\c", size: 0.08 });
  });

  it.each([
    "rect:left=.1:top=.2",
    "rect:left=.1:top=.2:width=1px:height=.4",
    "rect:left=.1:top=.2:width=1e99:height=.4",
    'rect:left=.1:top=.2:width=".3" onload="x":height=.4',
    "polygon:points=0,0 1,1",
    "circle:left=.1",
    "",
  ])("draws nothing for %s", (source) => {
    expect(parseShape(source)).toBeNull();
  });

  it("reads a place that is not a number as 0, as Anki does", () => {
    expect(parseShape("rect:left=x:width=.3:height=.4")).toMatchObject({ left: 0, top: 0 });
  });
});

describe("boxes and cards", () => {
  const field = `${rect("1", ":oi=1")}<br>${rect("2", ":oi=1")}<br>{{c0::image-occlusion:text:left=.1:top=.1:text=Label}}<br>`;

  it("makes one card per number, and none for a text", () => {
    expect(cardNumbers(readMasks(field))).toEqual([1, 2]);
    expect(cardNumbers(readMasks(rect("1,2")))).toEqual([1, 2]);
  });

  it("asks its own box and covers the others only with hide all", () => {
    const all = faceShapes(readMasks(field), 2);
    expect([all.asked.length, all.covered.length, all.texts.length]).toEqual([1, 1, 1]);
    const one = faceShapes(setHideAll(readMasks(field), false), 2);
    expect([one.asked.length, one.covered.length, one.texts.length]).toEqual([1, 0, 1]);
  });

  it("writes back what it read, byte for byte", () => {
    const odd = `${rect("1", ":fill=#ff0000:oi=1:new=a\\:b")}<br>{{c2::image-occlusion:star:x=1}}<br>`;
    expect(writeMasks(readMasks(odd))).toBe(odd);
  });

  it("writes a new box as Anki does", () => {
    const masks = [rectMask(1, { left: 0.1, top: 0.25, width: 1 / 3, height: 1 }, true)];
    expect(writeMasks(masks)).toBe("{{c1::image-occlusion:rect:left=.1:top=.25:width=.3333:height=1.:oi=1}}<br>");
    expect([display(0), display(1)]).toEqual([".0000", "1."]);
    expect(hidesAll(masks)).toBe(true);
    expect(hidesAll(setHideAll(masks, false))).toBe(false);
  });

  it("moves and sizes a shape and keeps the rest of it", () => {
    const [mask] = readMasks("{{c1::image-occlusion:ellipse:left=.1:top=.1:rx=.1:ry=.1:angle=100:oi=1}}");
    expect(placeMask(mask, { left: 0.5, top: 0.6, width: 0.4, height: 0.2 }).source).toBe("ellipse:left=.5:top=.6:rx=.2:ry=.1:angle=100:oi=1");
    const [poly] = readMasks("{{c1::image-occlusion:polygon:left=.0:top=.0:points=0,0 .2,0 .1,.2}}");
    expect(placeMask(poly, { left: 0.5, top: 0.5, width: 0.4, height: 0.2 }).source).toBe("polygon:left=.5:top=.5:points=.5,.5 .9,.5 .7,.7");
  });

  it("gives a new box the lowest number that no box has or had", () => {
    expect(freeNumber([1, 3])).toBe(2);
    expect(freeNumber([1, 2, 3])).toBe(4);
  });
});
