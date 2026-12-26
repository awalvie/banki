// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanCardHtml, imageNames, previewText, soundNames, takeSounds, withMedia } from "./card-html";

describe("cleanCardHtml", () => {
  it("keeps text and plain markup", () => {
    expect(cleanCardHtml("<b>huske</b> to <i>remember</i><br>ok")).toBe("<b>huske</b> to <i>remember</i><br>ok");
  });

  it("keeps the label a screen reader hears on a cloze blank", () => {
    const html = '<span class="cloze cloze-blank" role="img" aria-label="blank">•••</span>';
    expect(cleanCardHtml(html)).toBe(html);
  });

  it("strips scripts and event handlers", () => {
    const out = cleanCardHtml('<script>alert(1)</script>hi<img src="a.png" onerror="alert(2)"><a href="x.html" onclick="alert(3)">l</a>');
    expect(out).not.toMatch(/script|onerror|onclick|alert/);
    expect(out).toContain("hi");
    expect(out).toContain('src="a.png"');
  });

  it("strips frames, forms, styles and objects", () => {
    const out = cleanCardHtml('<iframe src="a.html"></iframe><form action="x"><input name="q"></form><style>b{}</style><object data="x"></object>text');
    expect(out).toBe("text");
  });

  it("drops remote src and href, keeps local names and data images", () => {
    const out = cleanCardHtml('<img src="https://evil.test/a.png"><img src="//evil.test/a.png"><a href="javascript:alert(1)">x</a><img src="cat.jpg"><img src="data:image/png;base64,AAAA">');
    expect(out).not.toMatch(/evil|javascript/);
    expect(out).toContain('src="cat.jpg"');
    expect(out).toContain('src="data:image/png;base64,AAAA"');
  });

  it.each([
    ["svg image with xlink:href", '<svg><image xlink:href="https://evil.test/a.png"/></svg>x'],
    ["svg image with href", '<svg><image href="https://evil.test/a.png"/></svg>x'],
    ["svg feImage", '<svg><filter><feImage href="https://evil.test/a.png"/></filter></svg>x'],
    ["svg use", '<svg><use href="https://evil.test/a.svg#a"/></svg>x'],
    ["math with href", '<math href="https://evil.test/"><mi>x</mi></math>x'],
    ["video poster", '<video poster="https://evil.test/a.png" src="a.mp4"></video>x'],
    ["background attribute", '<table background="https://evil.test/a.png"><tr><td background="https://evil.test/b.png">x</td></tr></table>'],
    ["srcset", '<img srcset="https://evil.test/a.png 2x" src="a.png">x'],
  ])("drops remote content from %s", (_name, html) => {
    expect(cleanCardHtml(html)).not.toMatch(/evil/);
  });

  // Everything a browser would read as another host, however it is written.
  it.each([
    ["backslashes", "\\\\evil.test\\a"],
    ["a slash and a backslash", "/\\evil.test/a"],
    ["a backslash and a slash", "\\/evil.test/a"],
    ["a line break after the slash", "/\n/evil.test/a"],
    ["a tab between the slashes", "/\t/evil.test/a"],
    ["a line break in the scheme", "ht\ntps://evil.test/a"],
    ["a tab in the scheme", "ht&#9;tps://evil.test/a"],
    ["a line break as an entity", "/&#10;/evil.test/a"],
    ["backslashes as entities", "&#92;&#92;evil.test&#92;a"],
    ["a control character first", "&#1;//evil.test/a"],
    ["no slashes after the scheme", "https:evil.test/a"],
    ["a protocol-relative address", "  //evil.test/a"],
  ])("loads nothing from an address with %s", (_name, url) => {
    const html = ["img", "audio", "video", "source", "track"].map((t) => `<${t} src="${url}" poster="${url}"></${t}>`).join("") + `<a href="${url}">l</a>`;
    expect(cleanCardHtml(html)).not.toMatch(/evil/);
  });

  // banki resolves only an image name and an inline raster or SVG image. Anything else would be a request to its own server.
  it.each([
    ["audio", '<audio src="a.mp3"></audio>'],
    ["video", '<video src="clip.mp4" poster="p.png"></video>'],
    ["source", '<video><source src="clip.mp4" srcset="a.png 2x"></video>'],
    ["track", '<video><track src="a.vtt"></video>'],
    ["link", '<a href="page.html">l</a>'],
    ["a blob address", '<img src="blob:http://localhost/1">'],
    ["a data page", '<a href="data:text/html,<script>1</script>">l</a><img src="data:text/html,a.png">'],
    ["a path", '<img src="/assets/a.png"><img src="a/../b.png">'],
    ["css url()", '<div style="background:url(a.png)">x</div><style>p{background:url(a.png)}</style>'],
    ["image-set in a picture", '<picture><source srcset="a.png"></picture>'],
  ])("keeps no address in %s", (_name, html) => {
    expect(cleanCardHtml(html)).not.toMatch(/(src|href|poster|srcset)=|url\(/);
  });

  it("keeps an image name with spaces, percent codes and marks", () => {
    for (const src of ["my cat.png", "a%20b.png", "caf\u00e9 (1).png", "pic#1.png", "what?.png", " hus.png "]) {
      expect(cleanCardHtml(`<img src="${src}">`), src).toContain("src=");
    }
  });
});

describe("previewText", () => {
  it("strips markup and keeps the words", () => {
    expect(previewText("<b>huske</b> <img src=x.png onerror=alert(1)> det")).toBe("huske det");
  });

  it("keeps words on two lines apart", () => {
    expect(previewText("one<br>two<div>three</div>")).toBe("one two three");
  });

  it("cuts to about 40 characters", () => {
    const out = previewText("<div>" + "ord ".repeat(30) + "</div>");
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out.endsWith("…")).toBe(true);
  });

  it("leaves a short text alone", () => {
    expect(previewText("a &amp; b")).toBe("a & b");
  });
});

describe("sounds", () => {
  it("takes [sound:] out of the text and lists the names", () => {
    expect(takeSounds("<b>huske</b> [sound:huske.wav]")).toEqual({ html: "<b>huske</b>", sounds: ["huske.wav"] });
    expect(takeSounds("huske<br>[sound:a.mp3]<br>&nbsp;[sound:b.mp3]").html).toBe("huske");
    expect(soundNames("a [sound:one.mp3] b [sound:caf%C3%A9.mp3]")).toEqual(["one.mp3", "caf\u00e9.mp3"]);
  });

  it("leaves text with no sound alone", () => {
    expect(takeSounds("huske")).toEqual({ html: "huske", sounds: [] });
  });

  it("keeps [sound:] out of a preview", () => {
    expect(previewText("huske [sound:huske.wav]")).toBe("huske");
  });
});

describe("images from stored media", () => {
  it("lists the local image names, not remote or inline ones", () => {
    const html = cleanCardHtml('<img src="hus.png"><img src="https://evil.test/a.png"><img src="data:image/png;base64,AAAA"><img src="a%20b.png">');
    expect(imageNames(html)).toEqual(["hus.png", "a b.png"]);
  });

  it("swaps a stored name for its object URL", () => {
    const html = cleanCardHtml('<p>x</p><img src="hus.png">');
    expect(withMedia(html, new Map([["hus.png", "blob:abc"]]))).toBe('<p>x</p><img src="blob:abc" alt="Picture">');
  });

  it("drops the source of an image while the store has not answered, so nothing is fetched", () => {
    const html = cleanCardHtml('<img src="mangler.png" alt="a">');
    expect(withMedia(html, new Map(), false)).not.toMatch(/src|missing/);
  });

  it("shows a placeholder with the alt text for an image that is not stored", () => {
    const out = withMedia(cleanCardHtml('<img src="mangler.png" alt="a house">'), new Map());
    expect(out).not.toMatch(/<img|src/);
    expect(out).toContain('class="bk-missing"');
    expect(out).toContain("Image missing: a house");
  });

  it("falls back to the file name, and does not take it as markup", () => {
    const out = withMedia(cleanCardHtml('<img src="a&lt;b.png">'), new Map());
    expect(out).toContain("Image missing: a&lt;b.png");
  });

  it("keeps an inline SVG image: an <img> never runs its scripts", () => {
    expect(cleanCardHtml('<img src="data:image/svg+xml;base64,PHN2Zy8+">')).toContain("data:image/svg+xml;base64,PHN2Zy8+");
  });

  it("leaves an inline image alone", () => {
    const html = cleanCardHtml('<img src="data:image/png;base64,AAAA">');
    expect(withMedia(html, new Map())).toContain("data:image/png;base64,AAAA");
  });
});

describe("previewText with maths", () => {
  it("is plain signs, with no marks", () => {
    expect(previewText(String.raw`Area \(\pi r^2\) <anki-mathjax>x</anki-mathjax>`)).toBe("Area πr² x");
  });
});
