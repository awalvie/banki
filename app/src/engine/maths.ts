/*
 * The marks of maths in card text, as Anki reads them (research section 13.1). Pure text, no DOM: the shell, the
 * card sides, search and the card lists use the same rules. Drawing is in `shell/maths.ts`.
 */
import { decodeEntities } from "./apkg/media";

export type MathsKind = "inline" | "display" | "dollar" | "dollars" | "latex";
/** `from` and `to` are the whole mark in the text. `body` is what is between the two marks, from `bodyAt`. */
export type MathsMark = { from: number; to: number; kind: MathsKind; bodyAt: number; body: string };
export type Formula = { tex: string; display: boolean };

/** A longer formula is not drawn. It also bounds the search for the end of `\(` and `\[`. */
export const MAX_FORMULA = 5000;

const CLOSE: Record<string, [MathsKind, string]> = {
  "\\(": ["inline", "\\)"],
  "\\[": ["display", "\\]"],
  "[$]": ["dollar", "[/$]"],
  "[$$]": ["dollars", "[/$$]"],
  "[latex]": ["latex", "[/latex]"],
};

/** The end of `\(` or `\[` maths, as MathJax finds it: not inside braces, and not the second half of `\\`. */
function endOfMathjax(text: string, from: number, close: string): number {
  let depth = 0;
  const stop = Math.min(text.length, from + MAX_FORMULA);
  for (let i = from; i < stop; i++) {
    const c = text[i];
    if (c === "\\") {
      if (depth <= 0 && text.startsWith(close, i)) return i;
      i++;
    } else if (c === "{") depth++;
    else if (c === "}") depth--;
  }
  return -1;
}

/** The maths in a text, in order. A mark that `accept` refuses is left, and the search goes on after its opening. */
export function findMaths(text: string, accept: (mark: MathsMark) => boolean = () => true): MathsMark[] {
  // Only for the marks: `[LATEX]` is a mark too. ASCII case only, so that the places stay the same.
  const lower = text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const last = new Map(Object.values(CLOSE).map(([, close]) => [close, lower.lastIndexOf(close)]));
  const opening = /\\\(|\\\[|\[\$\$\]|\[\$\]|\[latex\]/g;
  const marks: MathsMark[] = [];
  for (let found = opening.exec(lower); found; found = opening.exec(lower)) {
    const [kind, close] = CLOSE[found[0]];
    const start = opening.lastIndex;
    if (last.get(close)! < start) continue;
    // Like Anki's pattern, `[...]` maths holds at least one character.
    const end = close[0] === "\\" ? endOfMathjax(text, start, close) : lower.indexOf(close, start + 1);
    if (end < 0) continue;
    const mark = { from: found.index, to: end + close.length, kind, bodyAt: start, body: text.slice(start, end) };
    if (!accept(mark)) continue;
    marks.push(mark);
    opening.lastIndex = mark.to;
  }
  return marks;
}

/** `<anki-mathjax>` as the marks Anki's editor stores (`mathjax-element.svelte.ts`, `toStored`). */
export function ankiMathjax(html: string): string {
  if (!/<\/anki-mathjax>/i.test(html)) return html;
  return html.replace(/<anki-mathjax(?:[^<>]*?block="([^"<>]*)")?[^<>]*>([\s\S]*?)<\/anki-mathjax>/gi, (_, block: string | undefined, body: string) => {
    const tex = body.replace(/<br\s*\/?>/gi, "\n").replace(/^\n+|\n+$/g, "");
    return block !== undefined && block !== "false" ? `\\[${tex}\\]` : `\\(${tex}\\)`;
  });
}

/** Environments that hold one formula. The value is the environment to draw it with: none, or one with no numbers. */
const ENVIRONMENTS: Record<string, string | null> = {
  math: null,
  displaymath: null,
  equation: null,
  "equation*": null,
  align: "aligned",
  "align*": "aligned",
  gather: "gathered",
  "gather*": "gathered",
};

const INSIDE = String.raw`((?:\\[\s\S]|[^$\\])+)`;
const WRAPPERS: [RegExp, boolean][] = [
  [new RegExp(String.raw`^\$\$${INSIDE}\$\$$`), true],
  [new RegExp(String.raw`^\$${INSIDE}\$$`), false],
  [new RegExp(String.raw`^\\\(${INSIDE}\\\)$`), false],
  [new RegExp(String.raw`^\\\[${INSIDE}\\\]$`), true],
];

/**
 * The formula of a `[latex]` block, or null when the block needs more than maths: text, two formulas, or a document
 * or drawing command. A block is maths when the whole of it is one `$..$`, `$$..$$`, `\(..\)`, `\[..\]` or one
 * maths environment.
 */
export function latexMaths(source: string): Formula | null {
  const text = source.trim();
  for (const [wrapper, display] of WRAPPERS) {
    const inside = wrapper.exec(text);
    if (inside) return { tex: inside[1], display };
  }
  const begin = /^\\begin\{([a-z]+\*?)\}/.exec(text);
  const name = begin?.[1] ?? "";
  const end = `\\end{${name}}`;
  if (!begin || !Object.hasOwn(ENVIRONMENTS, name) || !text.endsWith(end)) return null;
  const body = text.slice(begin[0].length, -end.length);
  if (body.includes("$") || body.includes(end)) return null;
  const inner = ENVIRONMENTS[name];
  return { tex: inner ? `\\begin{${inner}}${body}\\end{${inner}}` : body, display: name !== "math" };
}

/** The formula of one mark, or null for a `[latex]` block that is not maths. */
export function formulaOf({ kind, body }: MathsMark): Formula | null {
  if (kind === "latex") return latexMaths(body);
  return { tex: body, display: kind === "display" || kind === "dollars" };
}

/** The text of a `[latex]` block as Anki reads it (`latex.rs`, `strip_html_for_latex`): breaks to new lines, no tags, entities as letters. */
const latexText = (html: string) => decodeEntities(html.replace(/<br\s*\/?>|<div>/gi, "\n").replace(/<[^<>]*>/g, "")).replace(/&nbsp;/g, " ");

/** True when the card text has a `[latex]` block that needs more than maths. */
export const latexCannotShow = (html: string): boolean => findMaths(html).some((mark) => mark.kind === "latex" && latexMaths(latexText(mark.body)) === null);

/** Plain text with the source of each formula and no marks, for card lists, toasts and search. */
export function plainMaths(text: string): string {
  let out = "";
  let at = 0;
  for (const mark of findMaths(text)) {
    out += text.slice(at, mark.from) + (mark.kind === "latex" ? (latexMaths(mark.body)?.tex ?? mark.body) : mark.body).trim();
    at = mark.to;
  }
  return out + text.slice(at);
}
