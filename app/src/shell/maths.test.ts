// @vitest-environment jsdom
import temml from "temml";
import { describe, expect, it } from "vitest";
import { revealCloze } from "../engine/cloze";
import { cleanCardHtml } from "./card-html";
import { markMaths } from "./maths";
import { renderMaths } from "./maths-render";

const card = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = cleanCardHtml(html);
  return root;
};
const formulas = (html: string) => markMaths(card(html)).map((m) => [m.tex, m.display]);
const draw = (html: string) => {
  const root = card(html);
  for (const m of markMaths(root)) m.draw(temml);
  return root;
};
const render = (tex: string, display = false) => renderMaths(temml, tex, display, document);

describe("maths in card text", () => {
  it("takes the source from the text, with entities and line breaks", () => {
    expect(formulas(String.raw`\(a &lt; b &amp; c\) \[x<br>y&nbsp;z<!-- c -->\]`)).toEqual([
      ["a < b & c", false],
      ["x\ny z", true],
    ]);
  });

  it("reads [$], [$$] and [latex], with their tags taken out", () => {
    expect(formulas("[$]<b>a</b>[/$] [$$]b<div>c</div>[/$$] [latex]$d$[/latex]")).toEqual([
      ["a", false],
      ["b\nc\n", true],
      ["d", false],
    ]);
  });

  it("leaves maths across other tags, and in code, as text", () => {
    expect(formulas(String.raw`\(<b>x</b>\) <code>\(y\)</code> <pre>\[z\]</pre> <div>\(a</div><div>b\)</div>`)).toEqual([]);
  });

  it("finds maths after an opening mark that does not match", () => {
    expect(formulas(String.raw`<div>\(a</div><div>\(b\)</div>`)).toEqual([["b", false]]);
  });

  it("draws MathML", () => {
    const root = draw(String.raw`Area \(\pi r^2\)`);
    expect(root.querySelector(".bk-maths math msup")).not.toBeNull();
    expect(root.textContent).not.toContain("\\(");
  });

  it("keeps the sign after a formula with it", () => {
    const root = draw(String.raw`Sum to \(n\)? Yes`);
    expect(root.querySelector(".bk-maths")?.textContent).toBe("n?");
    expect(root.textContent).toBe("Sum to n? Yes");
  });

  it("shows what it cannot draw as its source, with no error colour", () => {
    const source = String.raw`\(\nosuchcommand{x}\)`;
    const root = draw(source);
    expect(root.querySelector("math")).toBeNull();
    expect(root.textContent).toBe(source);
    expect(root.innerHTML).not.toContain("color");
  });
});

describe("cloze in maths", () => {
  const text = String.raw`\(E = {{c1::mc^2}} + {{c2::\frac{1}{2} }}\)`;

  it("shows a blank inside the formula, and not the answer", () => {
    const root = draw(revealCloze(text, 1, true));
    expect(root.querySelector("math .cloze-blank")?.textContent).toBe("•••");
    expect(root.textContent).not.toContain("c");
    expect(root.querySelector("math mfrac")).not.toBeNull();
  });

  it("shows the answer inside the formula", () => {
    expect(draw(revealCloze(text, 1, false)).querySelector("math .cloze")?.textContent).toBe("mc2");
  });

  it("keeps a }} of the formula inside the cloze", () => {
    const root = draw(revealCloze(String.raw`{{c1::\(\frac{1}{\sqrt{\pi}}\)}}`, 1, false));
    expect(root.querySelector(".cloze math msqrt")).not.toBeNull();
  });

  it("uses the hint in the blank, as words", () => {
    expect(draw(revealCloze(String.raw`\({{c1::x::the root}}\)`, 1, true)).querySelector("math .cloze-blank")?.textContent).toContain("the");
  });

  it("does not leak the answer when the formula cannot be drawn", () => {
    const root = draw(revealCloze(String.raw`\(\nosuch {{c1::secret}}\)`, 1, true));
    expect(root.textContent).not.toContain("secret");
  });
});

describe("maths that attacks", () => {
  it.each([
    String.raw`\href{https://evil.test/}{x}`,
    String.raw`\url{https://evil.test/}`,
    String.raw`\includegraphics{https://evil.test/a.png}`,
    String.raw`\class{bk-btn}{x}`,
    String.raw`\id{x}{y}`,
    String.raw`\style{background:url(https://evil.test/a)}{x}`,
    String.raw`\data{foo=bar}{x}`,
    String.raw`\htmlData{foo=bar}{x}`,
    String.raw`\ref{store}`,
    String.raw`\def\a{\a\a}\a`,
    String.raw`\newcommand{\a}{aaaaaaaaaa}\a`,
    String.raw`\gdef\a{x}`,
    String.raw`\let\a\b`,
    "x".repeat(20_000),
    String.raw`\sqrt{`.repeat(3000),
  ])("does not draw %s", (tex) => {
    expect(render(tex)).toBeNull();
  });

  it("adds no link, file, id or data attribute for any command", () => {
    const commands = String.raw`\href \url \includegraphics \class \id \style \data \label \ref \eqref \tag \color{red} \colorbox{url(x)}{y} \raisebox{9999em}{x} \rule{9999em}{9999em} \hspace{99999pt}`.split(" ");
    for (const command of commands) {
      for (const tex of [`${command}{https://evil.test/a}{b}`, command, `${command}{x}`]) {
        const html = (render(tex, true) as Element | null)?.outerHTML ?? "";
        expect(html, tex).not.toMatch(/href|src=|evil\.test"|url\(| id=|data-|9999/);
      }
    }
  });

  it("does not let card text make markup", () => {
    const root = draw(String.raw`\(\text{&lt;img src=x onerror=alert(1)&gt;}\)`);
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("math")).not.toBeNull();
  });

  it("finds the end of many open marks fast", () => {
    const start = performance.now();
    markMaths(card(String.raw`\( `.repeat(20_000)));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
