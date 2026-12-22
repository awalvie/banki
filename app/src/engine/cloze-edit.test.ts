import { describe, expect, it } from "vitest";
import { clozeSpans, revealCloze } from "./cloze";
import { blankNumbers, hideWords, nextBlank, setHint, showWords } from "./cloze-edit";

const hide = (text: string, words: string, n = 1) => {
  const from = text.indexOf(words);
  return hideWords(text, from, from + words.length, n)?.text ?? null;
};

describe("hide words", () => {
  it("makes Anki's marks and keeps spaces outside", () => {
    expect(hide("Oslo is the capital", "Oslo ")).toBe("{{c1::Oslo}} is the capital");
  });
  it("can hide around a blank and inside one", () => {
    expect(hide("a {{c1::b}}", "a {{c1::b}}", 2)).toBe("{{c2::a {{c1::b}}}}");
    expect(hide("{{c1::big house}}", "house", 2)).toBe("{{c1::big {{c2::house}}}}");
  });
  it("refuses half of a blank, a hint, `::` and nothing", () => {
    expect(hide("a {{c1::big}} house", "g}} ho", 2)).toBeNull();
    expect(hide("a {{c1::big}} house", "c1", 2)).toBeNull();
    expect(hide("{{c1::big::size}}", "size", 2)).toBeNull();
    expect(hide("std::vector", "std::vector")).toBeNull();
    expect(hide("a  b", "  ")).toBeNull();
  });
  it("refuses half of a tag, a sound or a formula", () => {
    expect(hide("<b>big</b> house", "big</b> house")).toBeNull();
    expect(hide('<img src="a.png">', "src")).toBeNull();
    expect(hide("[sound:a.mp3] x", "a.mp3")).toBeNull();
    expect(hide("see \\(x+1\\) now", "see \\(x")).toBeNull();
    expect(hide("<b>big</b> house", "<b>big</b>")).toBe("{{c1::<b>big</b>}} house");
  });
  it("hides maths whose braces would end the blank early", () => {
    for (const [text, words] of [["\\(\\frac{1}{x^{2}}\\)", "\\frac{1}{x^{2}}"], ["\\(a^{2}\\)", "a^{2}"], ["\\(\\frac{1}{x^{2}} + 1\\)", "x^{2}} + 1"]]) {
      const made = hide(text, words);
      if (made === null) continue;
      expect(clozeSpans(made)).toMatchObject({ unclosed: 0, spans: [{ numbers: [1] }] });
      expect(revealCloze(made, 1, false).replace(/<[^>]*>/g, "").replace(/ /g, "")).toBe(text.replace(/ /g, ""));
    }
    expect(hide("\\(a^{2}\\)", "a^{2}")).toBe("\\({{c1::a^{2} }}\\)");
    expect(hide("\\(a^{b^{2}}\\)", "\\(a^{b^{2}}\\)")).toBe("{{c1::\\(a^{b^{2}}\\)}}");
  });
});

describe("numbers", () => {
  it("takes the next number after all that are there or were", () => {
    expect(nextBlank(["no blank"])).toBe(1);
    expect(nextBlank(["{{c2::a}}", "{{c1,4::b}}"])).toBe(5);
    expect(nextBlank(["{{c1::a}}"], [3])).toBe(4);
    expect(blankNumbers(["{{c3::a}} {{c1::b}} {{c3::c}}"])).toEqual([1, 3]);
  });
});

describe("hints and showing again", () => {
  const text = "{{c1::Oslo}} in {{c2::{{c3::north}} Europe::where}}";
  const [oslo, outer, inner] = clozeSpans(text).spans;
  it("adds, changes and takes away a hint", () => {
    expect(setHint(text, oslo.from, "city")).toBe(text.replace("Oslo}}", "Oslo::city}}"));
    expect(setHint(text, outer.from, "")).toBe(text.replace("::where", ""));
    expect(setHint(text, inner.from, "a}}b")).toBeNull();
    expect(setHint(text, inner.from, "x}")).toBeNull();
  });
  it("shows words again and keeps the blanks inside", () => {
    expect(showWords(text, oslo)).toBe("Oslo in {{c2::{{c3::north}} Europe::where}}");
    expect(showWords(text, outer)).toBe("{{c1::Oslo}} in {{c3::north}} Europe");
  });
  it("counts a blank that never ends", () => {
    expect(clozeSpans("{{c1::a} b")).toEqual({ spans: [], unclosed: 1 });
  });
});
