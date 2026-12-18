import { describe, expect, it } from "vitest";
import { clozeLayout, clozeNumbers, revealCloze, unwrapClozes } from "./cloze";

/** The tests follow the cases in Anki's own `rslib/src/cloze.rs` (fd8bcb46cefe). */
const text = (html: string) => html.replace(/<[^>]*>/g, "");

describe("revealCloze", () => {
  it("blanks the active cloze on the front and keeps the others as text", () => {
    const t = "{{c1::a}} and {{c2::b}}";
    expect(text(revealCloze(t, 1, true))).toBe("••• and b");
    expect(text(revealCloze(t, 2, true))).toBe("a and •••");
  });

  it("shows every cloze as text on the back, the active one marked", () => {
    const t = "{{c1::a}} and {{c2::b}}";
    expect(revealCloze(t, 1, false)).toBe('<span class="cloze">a</span> and b');
    expect(revealCloze(t, 2, false)).toBe('a and <span class="cloze">b</span>');
  });

  it("shows the hint in the blank, and not on the back", () => {
    expect(revealCloze("{{c1::huske::to remember}}", 1, true)).toBe('<span class="cloze cloze-blank" role="img" aria-label="blank, hint: to remember">to remember</span>');
    expect(revealCloze("{{c1::huske::to remember}}", 1, false)).toBe('<span class="cloze">huske</span>');
  });

  it("blanks every cloze that holds the number: {{c1,2::..}}", () => {
    const t = "{{c1,2::shared}} word and {{c1::first}} vs {{c2::second}}";
    expect(text(revealCloze(t, 1, true))).toBe("••• word and ••• vs second");
    expect(text(revealCloze(t, 2, true))).toBe("••• word and first vs •••");
    expect(text(revealCloze(t, 2, false))).toBe("shared word and first vs second");
  });

  it("blanks the inside of a nested cloze with its outer one", () => {
    const t = "{{c1::outer {{c2::inner}}}}";
    expect(text(revealCloze(t, 1, true))).toBe("•••");
    expect(text(revealCloze(t, 2, true))).toBe("outer •••");
    expect(text(revealCloze(t, 1, false))).toBe("outer inner");
  });

  it("gives an empty text when no cloze has the number", () => {
    expect(revealCloze("{{c1::a}}", 2, true)).toBe("");
    expect(revealCloze("no cloze here", 1, true)).toBe("");
  });

  it("keeps a stray }} and text outside a cloze", () => {
    expect(text(revealCloze("a }} {{c1::b}}", 1, true))).toBe("a }} •••");
  });

  it("keeps HTML inside the text", () => {
    expect(revealCloze("<b>x</b> {{c1::<i>y</i>}}", 1, false)).toBe('<b>x</b> <span class="cloze"><i>y</i></span>');
  });

  it("reads non-Latin text", () => {
    expect(text(revealCloze("{{c1::日本}}語", 1, true))).toBe("•••語");
  });
});

describe("clozeNumbers", () => {
  it("lists each number once, and drops 0 and empty numbers", () => {
    expect([...clozeNumbers("{{c1,1,2::a}} {{c0,3::b}} {{c4,,5::c}}")].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("unwrapClozes", () => {
  it("keeps the text of every cloze and drops the hint", () => {
    expect(unwrapClozes("Jeg {{c1::gleder::hint}} meg {{c2::til}} ferien.")).toBe("Jeg gleder meg til ferien.");
  });
  it("drops an image occlusion shape", () => {
    expect(unwrapClozes("{{c1::image-occlusion:rect:left=.1:top=.1}}")).toBe("");
  });
});

describe("the parser's edge cases", () => {
  it("opens at most 10 clozes: the 11th is text, and its }} is a stray one", () => {
    const t = `${"{{c1::".repeat(11)}x${"}}".repeat(11)}`;
    expect(text(revealCloze(t, 1, true))).toBe("•••}}");
    expect(text(revealCloze(t, 1, false))).toBe("x}}");
  });

  it("drops a cloze that never closes, and its text", () => {
    expect(revealCloze("a {{c1::b", 1, true)).toBe("");
    expect(text(revealCloze("{{c1::a}} {{c2::b", 1, true))).toBe("••• ");
  });

  it("keeps HTML in a hint, and a screen reader hears the hint as text", () => {
    const html = revealCloze("{{c1::x::<b>hint</b>}}", 1, true);
    expect(html).toBe('<span class="cloze cloze-blank" role="img" aria-label="blank, hint: hint"><b>hint</b></span>');
  });

  it("calls a blank with no hint a blank for a screen reader", () => {
    expect(revealCloze("{{c1::x}}", 1, true)).toContain('role="img" aria-label="blank"');
  });

  it("does not take {{c::x}} or {{cx::y}} for a cloze", () => {
    expect(revealCloze("{{c::x}} {{c1::y}}", 1, false)).toBe('{{c::x}} <span class="cloze">y</span>');
  });
});

describe("unwrapClozes with nesting", () => {
  it("reads the words of nested clozes", () => {
    expect(unwrapClozes("{{c1::a {{c2::b::inner hint}}::outer hint}}")).toBe("a b");
  });
});

describe("clozeLayout", () => {
  const names = ["Text", "Back Extra"];
  it("reads the stock type: Text is the cloze, Back Extra shows under the answer", () => {
    expect(clozeLayout("{{cloze:Text}}", "{{cloze:Text}}<br>\n{{Back Extra}}", names)).toEqual({ text: 0, extras: [1] });
  });
  it("finds a cloze field that is not first, and every plain field of the answer in order", () => {
    expect(clozeLayout("{{cloze:B}}", "{{c}}{{cloze:B}}{{#A}}{{A}}{{/A}} {{C}}", ["A", "B", "C"])).toEqual({ text: 1, extras: [0, 2] });
  });
  it("reads the first field, with no extras, when no template names a cloze", () => {
    expect(clozeLayout("{{Front}}", "{{Back}}", ["Front", "Back"])).toEqual({ text: 0, extras: [] });
    expect(clozeLayout("{{cloze:Gone}}", "{{Back Extra}}", names)).toEqual({ text: 0, extras: [] });
  });
});
