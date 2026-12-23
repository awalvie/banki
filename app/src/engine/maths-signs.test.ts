import { describe, expect, it } from "vitest";
import { mathsSigns, signMaths } from "./maths-signs";

describe("maths as plain signs", () => {
  // The formulas of the maths deck (app/tests/fixtures/apkg/maths.apkg).
  it.each([
    [String.raw`A = \pi r^2`, "A = πr²"],
    [String.raw`(a+b)^6 = a^6 + 6a^5b + ... + b^6`, "(a+b)⁶ = a⁶ + 6a⁵b + ... + b⁶"],
    [String.raw`e^{i\pi} + 1 = 0`, "e^(iπ) + 1 = 0"],
    [String.raw`\ce{2H2 + O2 -> 2H2O}`, "2H₂ + O₂ → 2H₂O"],
    [String.raw`\sum_{k=1}^{n} k = \frac{n(n+1)}{2}`, "∑ₖ₌₁ⁿ k = (n(n+1))/2"],
    [String.raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`, "x = (−b ± √(b² − 4ac))/(2a)"],
    [String.raw`b^2 - 4ac > 0`, "b² − 4ac > 0"],
    [String.raw`\begin{aligned} a &= 1 \\ b &= 2 \end{aligned}`, "a = 1 ; b = 2"],
  ])("%s", (tex, signs) => expect(mathsSigns(tex)).toBe(signs));

  it("keeps the meaning where signs could run together", () => {
    expect(mathsSigns(String.raw`\frac{1}{2}x`)).toBe("(1/2)x");
    expect(mathsSigns(String.raw`\frac{a}{b}^2`)).toBe("(a/b)²");
    expect(mathsSigns(String.raw`\sqrt{2x}`)).toBe("√(2x)");
    expect(mathsSigns("x^ab")).toBe("x^(a)b");
    expect(mathsSigns("x^{ab}")).toBe("x^(ab)");
    expect(mathsSigns(String.raw`\sin x`)).toBe("sin x");
    expect(mathsSigns(String.raw`\ce{SO4^2- + Na+}`)).toBe("SO₄²⁻ + Na⁺");
  });

  it("keeps the source of a formula that it does not know", () => {
    for (const tex of [String.raw`\begin{pmatrix} 1 & 2 \end{pmatrix}`, String.raw`\binom{n}{k}`, String.raw`\frac{1}`, "a}", "{".repeat(100_000)]) {
      expect(mathsSigns(tex)).toBe(tex);
    }
  });

  it("changes only the maths in a text", () => {
    expect(signMaths(String.raw`Roots of [$]ax^2 + bx + c = 0[/$]? - costs $5`)).toBe("Roots of ax² + bx + c = 0? - costs $5");
    expect(signMaths(String.raw`[latex]\begin{displaymath}\alpha\end{displaymath}[/latex]`)).toBe("α");
  });
});
