// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { withMedia } from "./card-html";

const shown = (html: string) => withMedia(html, new Map());

describe("a pronunciation on a card", () => {
  it.each([
    ["du<br>/1dʉː/", 'du<br><span class="bk-say is-line">/¹dʉː/</span>'],
    ["du<br><i>/dʉː/</i><br>pronoun", 'du<br><i><span class="bk-say is-line">/dʉː/</span></i>pronoun'],
    ["<div>du</div><div>/dʉː/</div>", '<div>du</div><div><span class="bk-say is-line">/dʉː/</span></div>'],
    ["du <i>/dʉː/</i>", 'du <i><span class="bk-say">/dʉː/</span></i>'],
    ["du /<sup>1</sup>dʉː/", 'du <span class="bk-say">/¹dʉː/</span>'],
    ["<div>hus [hʉːs], a house</div>", '<div>hus <span class="bk-say">[hʉːs]</span>, a house</div>'],
    ["a /ˈeɪ/ or /ə/", 'a <span class="bk-say">/ˈeɪ/</span> or <span class="bk-say">/ə/</span>'],
    ["/hʉːs/", '<span class="bk-say is-alone">/hʉːs/</span>'],
  ])("%s", (html, out) => expect(shown(html)).toBe(out));

  it.each(["/etc/", "1/2 and 3/4", "see [1]", "and/or", "<code>/ə/</code>", "x<sup>2</sup>"])("leaves %s alone", (html) => expect(shown(html)).toBe(html));

  it("does not touch an attribute, and keeps text as text", () => {
    expect(shown('<img src="data:image/png;base64,AA" alt="x /ə/ y">')).toBe('<img src="data:image/png;base64,AA" alt="x /ə/ y">');
    expect(shown("/ə&lt;b&gt;/")).toBe('<span class="bk-say is-alone">/ə&lt;b&gt;/</span>');
  });
});
