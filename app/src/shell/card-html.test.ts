// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanCardHtml, previewText } from "./card-html";

describe("cleanCardHtml", () => {
  it("keeps text and plain markup", () => {
    expect(cleanCardHtml("<b>huske</b> to <i>remember</i><br>ok")).toBe("<b>huske</b> to <i>remember</i><br>ok");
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

  it("keeps a local video", () => {
    expect(cleanCardHtml('<video src="clip.mp4"></video>')).toContain('src="clip.mp4"');
  });
});

describe("previewText", () => {
  it("strips markup and keeps the words", () => {
    expect(previewText("<b>huske</b> <img src=x.png onerror=alert(1)> det")).toBe("huske det");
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
