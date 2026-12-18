import { describe, expect, it } from "vitest";
import { clozeNumbers, revealCloze, unwrapClozes } from "./cloze";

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
    expect(revealCloze("{{c1::huske::to remember}}", 1, true)).toBe('<span class="cloze cloze-blank">to remember</span>');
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
