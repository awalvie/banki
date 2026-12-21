// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { openField, saveField } from "./field-text";

const open = (stored: string) => openField(stored);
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

  it.each(["<b>x</b>", "List<String>", '<div style="color:red">x</div>', '<img src="a.png">', "<!-- n -->x", "<ul><li>x</li></ul>"])("keeps %s as source", (stored) => {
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
    "[sound:one.mp3] word\n[sound:two.mp3]",
    "å bo\u00a0: leve",
  ])("round trips %j", (text) => {
    const stored = save(text);
    const opened = open(stored);
    expect(opened.formatted).toBe(false);
    expect(save(opened.text)).toBe(stored);
    expect(opened.text.replaceAll("\u00a0", " ")).toBe(text.replaceAll("\u00a0", " "));
  });
});
