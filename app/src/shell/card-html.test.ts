// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanCardHtml } from "./card-html";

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
});
