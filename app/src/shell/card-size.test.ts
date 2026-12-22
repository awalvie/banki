import { describe, expect, it } from "vitest";
import { cardSize, fittedSize, plainLength, previewLine } from "./card-size";

describe("plainLength", () => {
  it("counts only the text a person reads", () => {
    expect(plainLength('<div><b>hus</b>et</div> <img src="a.png"> [sound:a.wav]<!-- x --><style>b{}</style>')).toBe(5);
  });
  it("counts a break as one space and an entity as one character", () => {
    expect(plainLength("a<br>b &amp;&nbsp;c")).toBe(7);
    expect(plainLength("x < y")).toBe(5);
  });
  it("leaves out ruby readings", () => {
    expect(plainLength("<ruby>食<rt>た</rt></ruby>べる")).toBe(3);
  });
  it("counts a character outside the basic plane once", () => {
    expect(plainLength("🦊🦊")).toBe(2);
  });
});

describe("cardSize", () => {
  it("steps down at 21 and at 61 characters", () => {
    expect(cardSize("a".repeat(20))).toBe("word");
    expect(cardSize("a".repeat(21))).toBe("line");
    expect(cardSize("a".repeat(60))).toBe("line");
    expect(cardSize("a".repeat(61))).toBe("text");
  });
  it("is a word for a picture with no text or one word", () => {
    expect(cardSize('<img src="a.png">')).toBe("word");
    expect(cardSize('hus<br><img src="a.png">')).toBe("word");
  });
  it("is a line for a short question over a picture", () => {
    expect(cardSize('Which organ is this?<br><img src="a.png">')).toBe("line");
  });
});

describe("card size with maths", () => {
  it("counts a formula as the signs it shows, not as its source", () => {
    expect(cardSize(String.raw`\(\frac{\alpha}{\beta} + \sqrt{\gamma}\)`)).toBe("word");
    expect(plainLength(String.raw`Area \(\pi r^{2}\)`)).toBe("Area xr2".length);
  });

  it("gives a formula on its own line at least the size of a line", () => {
    expect(cardSize(String.raw`\[x\]`)).toBe("line");
    expect(cardSize('<anki-mathjax block="true">x</anki-mathjax>')).toBe("line");
  });
});

it("previews card text in one short line, with no DOM", () => {
  expect(previewLine("<b>hus</b>ke<br>[sound:huske.wav]<img src=\"hus.png\">")).toBe("huske");
  expect(previewLine('<img src="hus.png">')).toBe("Picture");
  expect(previewLine("a &lt; b &amp;&nbsp;c &#229;")).toBe("a < b & c å");
  expect(previewLine("Area of a circle with radius \\(r\\)?", 12)).toBe("Area of a c…");
});

describe("fittedSize", () => {
  it("keeps the size when the longest word fits", () => {
    expect(fittedSize(56, 300, 300, 24)).toBe(56);
  });
  it("goes down until the longest word fits, in whole pixels", () => {
    expect(fittedSize(56, 400, 300, 24)).toBe(42);
    expect(fittedSize(56, 331, 300, 24)).toBe(50);
  });
  it("stops at the floor, where the word breaks", () => {
    expect(fittedSize(56, 3000, 300, 24)).toBe(24);
  });
  it("does not make a side that is under the floor larger", () => {
    expect(fittedSize(20, 400, 300, 24)).toBe(20);
  });
});
