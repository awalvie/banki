/*
 * A formula as one line of plain signs, for card rows, search hits and toasts: `\sum_{k=1}^{n} k` is `∑ₖ₌₁ⁿ k`.
 * Drawn maths does not fit a row: a fraction is taller than the line, and a cut formula reads as another one.
 * A formula with a command that is not known here stays as its source, so a row never shows a wrong formula.
 * Pure text, so the phone app uses it too. Search does not use it: it matches the source (`plainMaths`).
 */
import { findMaths, latexMaths } from "./maths";

/** Signs that stand between two terms: a space on each side. */
const BETWEEN: Record<string, string> = {
  pm: "±", mp: "∓", times: "×", div: "÷", cdot: "·", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠",
  approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝", ll: "≪", gg: "≫", to: "→", rightarrow: "→",
  longrightarrow: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", implies: "⇒", Leftarrow: "⇐",
  Leftrightarrow: "⇔", iff: "⇔", mapsto: "↦", rightleftharpoons: "⇌", in: "∈", notin: "∉", subset: "⊂",
  subseteq: "⊆", supset: "⊃", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖", wedge: "∧", land: "∧", vee: "∨",
  lor: "∨", oplus: "⊕", otimes: "⊗", perp: "⊥", parallel: "∥", mid: "∣",
};

const LETTERS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
  vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ",
  varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ",
  omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ",
  Omega: "Ω", sum: "∑", prod: "∏", int: "∫", iint: "∬", oint: "∮", partial: "∂", nabla: "∇", infty: "∞",
  forall: "∀", exists: "∃", neg: "¬", lnot: "¬", emptyset: "∅", varnothing: "∅", angle: "∠", triangle: "△",
  circ: "∘", degree: "°", prime: "′", hbar: "ℏ", ell: "ℓ", Re: "ℜ", Im: "ℑ", aleph: "ℵ", ldots: "…", dots: "…",
  cdots: "⋯", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", vert: "|", Vert: "‖",
  "{": "{", "}": "}", "|": "‖", "%": "%", $: "$", "&": "&", "#": "#", _: "_",
};

const FUNCTIONS = new Set("sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp lim max min sup inf det gcd deg dim ker arg".split(" "));
/** Commands that change only the look or the room around a sign. */
const DROPPED = new Set("left right middle big Big bigg Bigg bigl bigr Bigl Bigr displaystyle textstyle limits nolimits".split(" "));
const SPACES = new Set([",", ";", ":", " ", "quad", "qquad"]);
const WORDS = new Set("text textbf textit textrm mbox mathrm mathbf mathit mathsf operatorname".split(" "));
const ACCENTS: Record<string, string> = { vec: "\u20d7", hat: "\u0302", bar: "\u0304", overline: "\u0305", tilde: "\u0303", dot: "\u0307", ddot: "\u0308" };
const SETS: Record<string, string> = { C: "ℂ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" };

const table = (from: string, to: string) => new Map([...from].map((c, i) => [c, [...to][i]]));
// Only the signs that common fonts have.
const UP = table("0123456789+−=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ");
const DOWN = table("0123456789+−=()aeoxhklmnpst", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜ");

/** One term: a number or a letter, with its scripts, or a text that is in brackets as a whole. */
function isTerm(text: string): boolean {
  if (/^√?(?:\d+(?:[.,]\d+)?|\p{L}\p{M}*|∞)[⁰¹²³⁴-⁹⁺⁻⁼⁽⁾ⁿⁱ₀-₎ₐ-ₜ′']*$/u.test(text)) return true;
  if (!/^√?\(.*\)[⁰¹²³⁴-⁹ⁿ]*$/u.test(text)) return false;
  let depth = 0;
  for (let i = text.indexOf("("); i <= text.lastIndexOf(")"); i++) {
    depth += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
    if (depth === 0) return i === text.lastIndexOf(")");
  }
  return false;
}
const term = (text: string) => (isTerm(text) ? text : `(${text})`);

/** A fraction needs brackets next to a factor: `(1/2)x` is not `1/2x`. A script with `^` needs them before a letter. */
type Part = { text: string; fraction?: boolean; script?: { sign: string; of: string } };

const OPEN_BEFORE = /(?:^|[=+−<>≤≥≠≈≡±∓→⇒⇔([{,;:·×|])$/u;
const OPEN_AFTER = /^(?:$|[=+−<>≤≥≠≈≡±∓→⇒⇔)\]},;:.?!·×|])/u;

function join(parts: Part[]): string {
  const rest = (i: number) => parts.slice(i).map((p) => p.text).join("").trimStart();
  let out = "";
  parts.forEach((part, i) => {
    if (part.fraction && !(OPEN_BEFORE.test(out.trimEnd()) && OPEN_AFTER.test(rest(i + 1)))) out += `(${part.text})`;
    else if (part.script && /^[\p{L}\p{N}]/u.test(parts[i + 1]?.text ?? "")) out += `${part.script.sign}(${part.script.of})`;
    else out += part.text;
  });
  return out.replace(/\s+/g, " ").trim();
}

class Unknown extends Error {}

/** `\ce{2H2 + O2 -> 2H2O}`: counts go down, charges go up. Anything more than that is not known. */
function chemistry(source: string): string {
  if (!/^[A-Za-z0-9 ()[\]+\-<=>^.]*$/.test(source)) throw new Unknown();
  const up = (charge: string) => [...charge.replace(/-/g, "−")].map((c) => UP.get(c) ?? c).join("");
  return source
    .replace(/<=>/g, "⇌")
    .replace(/->/g, "→")
    .replace(/\^(\d*[+-])/g, (_, charge: string) => up(charge))
    .replace(/(?<=[A-Za-z)\]])\d+/g, (count) => [...count].map((c) => DOWN.get(c)).join(""))
    .replace(/(?<=[A-Za-z₀-₉)\]])[+-](?=$|[ )\]])/g, up)
    .replace(/[<=>^]/g, (sign) => {
      if (sign === "=") return sign;
      throw new Unknown();
    });
}

function read(tex: string): string {
  let at = 0;

  /** The text between the braces that start here, as written. */
  const braces = (): string => {
    while (tex[at] === " ") at++;
    if (tex[at] !== "{") throw new Unknown();
    const from = ++at;
    for (let depth = 0; at < tex.length; at++) {
      if (tex[at] === "\\") at++;
      else if (tex[at] === "{") depth++;
      else if (tex[at] === "}" && depth-- === 0) return tex.slice(from, at++);
    }
    throw new Unknown();
  };

  /** What a command or a script takes: a group, or the next sign. */
  const argument = (): string => {
    while (/\s/.test(tex[at] ?? "")) at++;
    if (at >= tex.length || tex[at] === "}") throw new Unknown();
    if (tex[at] === "{") {
      at++;
      return join(list(true));
    }
    return join([next()]);
  };

  const script = (sign: "^" | "_"): Part => {
    const of = argument();
    if (sign === "^" && of === "∘") return { text: "°" };
    const signs = [...of.replace(/ /g, "")].map((c) => (sign === "^" ? UP : DOWN).get(c));
    if (signs.length > 0 && signs.every(Boolean)) return { text: signs.join("") };
    const plain = /^(\d+|.)$/u.test(of);
    return { text: plain ? sign + of : `${sign}(${of})`, script: plain ? { sign, of } : undefined };
  };

  const command = (name: string): Part => {
    if (Object.hasOwn(BETWEEN, name)) return { text: ` ${BETWEEN[name]} ` };
    if (Object.hasOwn(LETTERS, name)) return { text: LETTERS[name] };
    if (SPACES.has(name)) return { text: " " };
    if (name === "!") return { text: "" };
    if (name === "\\") return { text: "; " };
    if (DROPPED.has(name)) {
      // `\left.` is no bracket at all.
      if (tex[at] === ".") at++;
      return { text: "" };
    }
    if (FUNCTIONS.has(name)) return { text: /^ *[\p{L}\p{N}\\]/u.test(tex.slice(at)) ? `${name} ` : name };
    if (WORDS.has(name)) {
      const words = braces();
      if (/[\\{}$]/.test(words)) throw new Unknown();
      return { text: words };
    }
    if (name === "mathbb") {
      const set = braces();
      return { text: SETS[set] ?? set };
    }
    if (Object.hasOwn(ACCENTS, name)) {
      const under = argument();
      if ([...under].length !== 1) throw new Unknown();
      return { text: under + ACCENTS[name] };
    }
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const top = argument();
      return { text: `${term(top)}/${term(argument())}`, fraction: true };
    }
    if (name === "sqrt") {
      let root = "√";
      if (tex[at] === "[") {
        const end = tex.indexOf("]", at);
        const index = tex.slice(at + 1, end);
        if (index !== "3" && index !== "4") throw new Unknown();
        root = index === "3" ? "∛" : "∜";
        at = end + 1;
      }
      return { text: root + term(argument()) };
    }
    if (name === "ce") return { text: chemistry(braces()) };
    // Lines of one formula. A matrix or cases cannot be one line of signs.
    if (name === "begin" || name === "end") {
      if (!/^(aligned|gathered)$/.test(braces())) throw new Unknown();
      return { text: "" };
    }
    throw new Unknown();
  };

  const next = (): Part => {
    const c = tex[at++];
    if (c === "\\") {
      const name = /^([a-zA-Z]+|[\s\S])/.exec(tex.slice(at))?.[1];
      if (!name) throw new Unknown();
      at += name.length;
      // As in TeX, the spaces after a word command are not text.
      if (/^[a-zA-Z]/.test(name)) while (/\s/.test(tex[at] ?? "")) at++;
      return command(name);
    }
    if (c === "^" || c === "_") return script(c);
    if (c === "{") return { text: join(list(true)) };
    if (c === "-") return { text: "−" };
    if (c === "&") return { text: "" };
    if (c === "~") return { text: " " };
    if (c === "%" || c === "$" || c === "#") throw new Unknown();
    // A number is one part, so that a fraction after it gets brackets.
    return { text: c };
  };

  function list(inGroup: boolean): Part[] {
    const parts: Part[] = [];
    while (at < tex.length) {
      if (tex[at] === "}") {
        if (!inGroup) throw new Unknown();
        at++;
        return parts;
      }
      parts.push(next());
    }
    if (inGroup) throw new Unknown();
    return parts;
  }

  return join(list(false));
}

/** The formula in plain signs, or its source when it has something that is not known here. */
export function mathsSigns(tex: string): string {
  try {
    return read(tex);
  } catch (e) {
    // RangeError: braces nested too deep.
    if (e instanceof Unknown || e instanceof RangeError) return tex.trim();
    throw e;
  }
}

/** Like `plainMaths`, with each formula in plain signs. For text that a person reads on one line. */
export function signMaths(text: string): string {
  let out = "";
  let at = 0;
  for (const mark of findMaths(text)) {
    const tex = mark.kind === "latex" ? (latexMaths(mark.body)?.tex ?? mark.body) : mark.body;
    out += text.slice(at, mark.from) + mathsSigns(tex);
    at = mark.to;
  }
  return out + text.slice(at);
}
