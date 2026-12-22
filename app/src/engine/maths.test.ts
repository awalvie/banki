import { describe, expect, it } from "vitest";
import { ankiMathjax, findMaths, latexCannotShow, latexMaths, plainMaths } from "./maths";

const found = (text: string) => findMaths(text).map((m) => [text.slice(m.from, m.to), m.kind]);

describe("finding maths", () => {
  it("finds each of Anki's marks", () => {
    expect(found(String.raw`a \(x\) b \[y\] [$]z[/$] [$$]w[/$$] [latex]$v$[/latex]`)).toEqual([
      [String.raw`\(x\)`, "inline"],
      [String.raw`\[y\]`, "display"],
      ["[$]z[/$]", "dollar"],
      ["[$$]w[/$$]", "dollars"],
      ["[latex]$v$[/latex]", "latex"],
    ]);
  });

  it("does not end maths at a closing mark inside braces or after a line break mark", () => {
    expect(found(String.raw`\(\text{a \) b}\)`)).toEqual([[String.raw`\(\text{a \) b}\)`, "inline"]]);
    expect(found(String.raw`\[a \\] b\]`)).toEqual([[String.raw`\[a \\] b\]`, "display"]]);
  });

  it("leaves an opening mark with no end as text, and single dollars", () => {
    expect(found(String.raw`\(x and $5 to $6`)).toEqual([]);
    expect(found(String.raw`\(x \[y\]`)).toEqual([[String.raw`\[y\]`, "display"]]);
  });
});

describe("anki-mathjax", () => {
  it("becomes the marks, as Anki's editor stores it", () => {
    expect(ankiMathjax('<anki-mathjax>x</anki-mathjax> <anki-mathjax block="true"><br>y<br></anki-mathjax>')).toBe(String.raw`\(x\) \[y\]`);
  });
});

describe("[latex] blocks", () => {
  it.each([
    ["$x^2$", "x^2", false],
    ["$$x$$", "x", true],
    [String.raw`\[x\]`, "x", true],
    [String.raw`\begin{math}x\end{math}`, "x", false],
    [String.raw`\begin{displaymath}x\end{displaymath}`, "x", true],
    [String.raw`\begin{equation*}x\end{equation*}`, "x", true],
    [String.raw`\begin{align*}a &= b\end{align*}`, String.raw`\begin{aligned}a &= b\end{aligned}`, true],
  ])("reads %s as maths", (source, tex, display) => {
    expect(latexMaths(source)).toEqual({ tex, display });
  });

  it.each([
    "Let $x$ be a number",
    "$a$ and $b$",
    String.raw`\documentclass{article}\begin{document}$x$\end{document}`,
    String.raw`\begin{tikzpicture}\draw (0,0);\end{tikzpicture}`,
    "plain words",
  ])("does not read %s as maths", (source) => {
    expect(latexMaths(source)).toBeNull();
  });

  it("says which text banki cannot show, with tags and entities read as Anki does", () => {
    expect(latexCannotShow("[latex]$a<br>&lt; b$[/latex]")).toBe(false);
    expect(latexCannotShow("[LATEX]<div>\\begin{tabular}{c}a\\end{tabular}</div>[/LATEX]")).toBe(true);
    expect(latexCannotShow("[latex] with no end")).toBe(false);
  });
});

describe("short plain text", () => {
  it("is the source without the marks", () => {
    expect(plainMaths(String.raw`Area: \(\pi r^2\), [$]x[/$] and [latex]\begin{math}y\end{math}[/latex].`)).toBe(String.raw`Area: \pi r^2, x and y.`);
  });
});
