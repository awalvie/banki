// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { openField, saveField } from "./field-text";

const open = (stored: string) => {
  const { text, formatted } = openField(stored);
  return { text, formatted };
};
const save = (text: string) => saveField(text, false);

describe("openField", () => {
  it.each([
    ["plain words", "huske", "huske"],
    ["entities", "a &lt; b &amp; &quot;c&quot; &#39;d&#x27;", 'a < b & "c" \'d\''],
    ["br", "one<br>two<br />three", "one\ntwo\nthree"],
    ["divs, as Anki writes them", "one<div>two</div><div><br></div><div>three</div>", "one\ntwo\n\nthree"],
    ["paragraphs", "<p>one</p>\n<p>two</p>", "one\ntwo"],
    ["a trailing br", "one<br>", "one"],
    ["space between tags", "<div>\n  one\n</div>\n", "one"],
    ["typed before, with real line breaks", "one\ntwo", "one\ntwo"],
    ["a lone <", "a < b", "a < b"],
    ["a sound mark, left as it is", "x [sound:a &amp; b  c.mp3]<br>y", "x [sound:a &amp; b  c.mp3]\ny"],
  ])("opens %s as plain text", (_name, stored, text) => {
    expect(open(stored)).toEqual({ text, formatted: false });
  });

  it.each(["<b>x</b>", "List<String>", '<div style="color:red">x</div>', 'a <img src="a.png"> b', "<!-- n -->x", "<ul><li>x</li></ul>"])("keeps %s as source", (stored) => {
    expect(open(stored)).toEqual({ text: stored, formatted: true });
  });
});

describe("saveField", () => {
  it("escapes the text and writes <br> for a line break", () => {
    expect(save("List<String> & co\nnext")).toBe("List&lt;String&gt; &amp; co<br>next");
  });

  it("keeps spaces that HTML would fold", () => {
    expect(save("  a  b")).toBe("a &nbsp;b");
    expect(save("a\n  b")).toBe("a<br>&nbsp;&nbsp;b");
  });

  it("leaves a sound mark as it is", () => {
    expect(save("<x> [sound:a <&>  b.mp3]")).toBe("&lt;x&gt; [sound:a <&>  b.mp3]");
  });

  it("writes source view text as it is", () => {
    expect(saveField("<b>x</b>\n", true)).toBe("<b>x</b>\n");
  });

  it.each([
    'a < b > c & "d" \'e\'',
    "List<String>",
    "&amp; is not an ampersand",
    "one\ntwo\n\nthree",
    "a   b\n  indented",
    "word [sound:one.mp3] [sound:two.mp3] more",
    "å bo\u00a0: leve",
  ])("round trips %j", (text) => {
    const stored = save(text);
    const opened = open(stored);
    expect(opened.formatted).toBe(false);
    expect(save(opened.text)).toBe(stored);
    expect(opened.text.replaceAll("\u00a0", " ")).toBe(text.replaceAll("\u00a0", " "));
  });
});

const HUS = '<img src="hus.png" alt="hus">';

describe("pictures at the start and end of a field", () => {
  it.each([
    ["alone", HUS, "", [], [HUS]],
    ["after the text", `house<br>${HUS}`, "house", [], [HUS]],
    ["before the text", `${HUS}<br>house`, "house", [HUS], []],
    ["in a div, as Anki writes it", `<div>house</div><div>${HUS}</div>`, "house", [], [HUS]],
    ["two of them", `house ${HUS}<br><img src=b.jpg>`, "house", [], [HUS, "<img src=b.jpg>"]],
    ["with a > in an attribute", '<img alt="a > b" src="c.png">', "", [], ['<img alt="a > b" src="c.png">']],
  ])("are taken out of the text: %s", (_name, stored, text, before, after) => {
    expect(openField(stored)).toEqual({ text, formatted: false, before, after });
  });

  it("are taken out of a field with formatting too, and the source keeps its tags", () => {
    expect(openField(`<b>house</b><br>${HUS}`)).toEqual({ text: "<b>house</b>", formatted: true, before: [], after: [HUS] });
    expect(openField(`<div><b>a</b></div><div>${HUS}</div>`)).toMatchObject({ text: "<div><b>a</b></div>", after: [HUS] });
    expect(openField(`<b>a<br>${HUS}</b>`)).toMatchObject({ text: `<b>a<br>${HUS}</b>`, after: [] });
    expect(openField(`<div class="x">a<br>${HUS}</div>`)).toMatchObject({ text: `<div class="x">a<br>${HUS}</div>`, after: [] });
  });

  it("stay in the source when one is between words", () => {
    const stored = `${HUS}a ${HUS} b<br>${HUS}`;
    expect(openField(stored)).toEqual({ text: stored, formatted: true, before: [], after: [] });
  });

  it("are written back around the text, each on its own line", () => {
    expect(saveField("a & b", false, ["<img src=a.png>"], ["<img src=b.png>"])).toBe("<img src=a.png><br>a &amp; b<br><img src=b.png>");
    expect(saveField("", false, [], [HUS])).toBe(HUS);
    expect(saveField("<b>x</b>", true, [], [HUS])).toBe(`<b>x</b><br>${HUS}`);
  });
});

describe("a sound in a field", () => {
  it("is taken out at the start and end, with pictures, and stays in the text between words", () => {
    expect(openField(`[sound:a.mp3]<br>huske<br><img src="b.png">[sound:c.mp4]`)).toEqual({ text: "huske", formatted: false, before: ["[sound:a.mp3]"], after: ['<img src="b.png">', "[sound:c.mp4]"] });
    expect(openField("a [sound:a.mp3] b")).toEqual({ text: "a [sound:a.mp3] b", formatted: false, before: [], after: [] });
  });

  it.each(["huske [sound:huske.mp3]", "huske<br>[sound:huske.mp3]", '[sound:huske.mp3]<br><img src="hus.png">', '<div>huske [sound:huske.mp3]</div><div><img src="hus.png"></div>'])(
    "stays when the text of %s is edited",
    (stored) => {
      const { text, formatted, before, after } = openField(stored);
      expect(formatted).toBe(false);
      const saved = saveField(`${text} and more`, formatted, before, after);
      expect(saved).toContain("[sound:huske.mp3]");
      if (stored.includes("<img")) expect(saved).toContain('<img src="hus.png">');
    },
  );
});
