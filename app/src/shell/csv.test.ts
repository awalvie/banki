// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { decodeList, parseList, type DeckRowOfCard } from "../engine";
import { revealCloze } from "../engine/cloze";
import { plainLength } from "./card-size";
import { textToField } from "../engine/field-html";
import { csvOf, hasMedia, plainText } from "./csv";

const row = (front: string, back: string, more: Partial<DeckRowOfCard> = {}): DeckRowOfCard => ({ front, back, tags: [], deck: "Norsk", ...more });
const read = (text: string, name = "Norsk.csv") => parseList(decodeList(new TextEncoder().encode(text))!, { name });

const HARD = [
  'He said "hei"', '"quoted from start to end"', "a \"", "two\nlines", "a\n\nblank line between", "komma, komma, komma",
  "semi; colon; and; more;", "=1+1", "+47 22 33 44 55", "- a dash", "-ene", "-5", "@home", "a  b", "x < y & z > w", "&nbsp; as words",
  "# not a comment", "front,back,tags,deck", "Å, æ, ø, and 日本語", "a ;\nb ;\nc", "tab\tinside", "’’", "[latex]x[/latex] \\(x^2\\)",
];

describe("the CSV file", () => {
  it("holds the title and note of a picture card, no boxes, and leaves out one with neither", () => {
    const occlusion = { asked: [], covered: [], texts: [], image: '<img src="kart.png">', place: 1, count: 2 };
    const rows = [row("Huset", "house", { occlusion }), row("", "", { occlusion })];
    expect(csvOf(rows)).toBe('\ufefffront,back,tags,deck\r\n"Huset","house","","Norsk"\r\n');
    // The picture does not go along, and banki says so.
    expect(hasMedia(rows)).toBe(true);
  });

  it("comes back through the list import with the same text", () => {
    const rows = HARD.map((text, i) => row(textToField(text), textToField(HARD[HARD.length - 1 - i]), { tags: ["verb", "A1::uke"] }));
    const list = read(csvOf(rows));
    expect(list.cards).toEqual(rows.map((r) => ({ front: r.front, back: r.back, tags: r.tags })));
    expect(list.skipped.map((s) => s.why)).toEqual(["header"]);
    expect([list.deckName, list.deckCount]).toEqual(["Norsk", 1]);
  });

  it("is read back also from a .txt name, and when a spreadsheet saved it with semicolons", () => {
    const text = csvOf([row("a, b", "c; d")]);
    for (const saved of [text, text.replaceAll('","', '";"').replace("front,back,tags,deck", "front;back;tags;deck")]) {
      expect(read(saved, "x.txt").cards).toEqual([{ front: "a, b", back: "c; d", tags: [] }]);
    }
  });

  it("starts with a byte order mark and quotes every cell", () => {
    expect(csvOf([row("hus", "house", { tags: ["a"] })])).toBe('\ufefffront,back,tags,deck\r\n"hus","house","a","Norsk"\r\n');
  });

  it("puts a tab before what a spreadsheet would run, but not before a number", () => {
    expect(csvOf([row("=A1", "-5"), row("-5 °C", "@x")])).toContain('"\t=A1","-5","","Norsk"\r\n"\t-5 °C","\t@x"');
  });

  it("names a sub-deck by its own name when all cards are in it", () => {
    const list = read(csvOf([row("a", "b", { deck: "Norsk::Verb" })]));
    expect(list.deckName).toBe("Verb");
    expect(read(csvOf([row("a", "b"), row("c", "d", { deck: "Norsk::Verb" })])).deckCount).toBe(2);
  });

  it("gives the words of formatted sides, without pictures and sounds", () => {
    expect(plainText('<div><b>hus</b></div><div>a &aring; <img src="a.png"> [sound:a.mp3]</div><ul><li>en</li><li>et</li></ul>')).toBe("hus\na å\nen\net");
    expect(plainText("<ruby><rb>日本</rb><rt>にほん</rt></ruby>")).toBe("日本[にほん]");
    expect(plainText("<anki-mathjax>x^2</anki-mathjax>")).toBe("\\(x^2\\)");
    expect(plainText('<img src="a.png">')).toBe("");
    expect(hasMedia([row('<img src="a.png">', "b")])).toBe(true);
    expect(hasMedia([row("a", "b")])).toBe(false);
  });
});

describe("a blank with a hint", () => {
  const front = revealCloze("Oslo is the capital of {{c1::Norway::country}}.", 1, true);
  it("has its hint in brackets in the file", () => {
    expect(plainText(front)).toBe("Oslo is the capital of [country].");
  });
  it("is as long as on the card, with no brackets", () => {
    expect(plainLength(front)).toBe("Oslo is the capital of country.".length);
  });
});
