import { ankiMathjax, findMaths, plainMaths, signMaths, stripSounds } from "../engine";

/**
 * How big the front of a card is, by the length of its plain text: a word, a line, or a long text.
 * A pure function with no DOM, so the phone app can use it too.
 */
export type CardSize = "word" | "line" | "text";

const WORD_MAX = 20;
const LINE_MAX = 60;

/** The text of card text with no markup, entities still as written. */
function untagged(html: string): string {
  return stripSounds(ankiMathjax(html))
    .replace(/<!--[\s\S]*?-->/g, "")
    // A label under the word (engine/sides.ts) does not make the word smaller.
    .replace(/<div class="card-small">[\s\S]*?<\/div>/g, " ")
    // Not shown, or small text above other text.
    .replace(/<(style|script|rt|rp)\b[\s\S]*?<\/\1>/gi, "")
    // A line break or a new block parts two words. Other tags do not: "<b>a</b>b" is one word.
    .replace(/<\/?(br|hr|p|div|ul|ol|li|table|tr|td|th|pre|blockquote|h[1-6])\b[^>]*>/gi, " ")
    .replace(/<[a-z/!][^>]*>/gi, "")
    .replace(/&nbsp;/gi, " ");
}

/** The brackets of a hint (engine/cloze.ts). They are not on the face. */
const MARKS = /<span class="cloze-mark">.<\/span>/g;

const ENTITY = /&(#\d+|#x[\da-f]+|[a-z]+);/gi;

/** The text a person reads in card text, on one line. Tags, pictures and sounds do not count. */
const plainText = (html: string): string => shortMaths(untagged(html.replace(MARKS, "")).replace(ENTITY, "x")).replace(/\s+/g, " ").trim();

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/**
 * The plain text of card text, cut to `max` characters, for the Undo toast of the phone app, which has no DOM
 * (the web uses `previewText` in card-html.ts). An entity that is not common stays as written.
 */
export function previewLine(html: string, max = 40): string {
  const decoded = untagged(html).replace(ENTITY, (all, code: string) => {
    if (code[0] !== "#") return NAMED[code.toLowerCase()] ?? all;
    const point = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : all;
  });
  // A side with only a picture still has a name, as in `previewText`.
  const text = signMaths(decoded).replace(/\s+/g, " ").trim() || (/<img\b/i.test(html) ? "Picture" : "");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Each formula as about as many characters as it shows: a command is one sign, braces and script marks are none,
 * and the words of `\text` count.
 */
function shortMaths(text: string): string {
  let out = "";
  let at = 0;
  for (const mark of findMaths(text)) {
    const signs = plainMaths(text.slice(mark.from, mark.to))
      .replace(/\\(?:begin|end)\{[^{}]*\}|\\(?:d|t|c)?frac|\\(?:sqrt|text|math[a-z]+|operatorname|left|right|quad|qquad)(?![a-z])/gi, "")
      .replace(/\\(?:[a-z]+|.)/gi, "x")
      .replace(/[{}^_&\s]/g, "");
    out += text.slice(at, mark.from) + signs;
    at = mark.to;
  }
  return out + text.slice(at);
}

/**
 * The size of a side whose widest word is `widest` px at `size` px, in `room` px: as large as lets the word fit, and
 * no smaller than `floor`. Under the floor the word breaks.
 */
export function fittedSize(size: number, widest: number, room: number, floor: number): number {
  if (widest <= room || size <= floor) return size;
  return Math.max(floor, Math.floor((size * room) / widest));
}

/** The number of characters a person reads in card text. */
export const plainLength = (html: string): number => [...plainText(html)].length;

export function cardSize(html: string): CardSize {
  const length = plainLength(html);
  if (length > LINE_MAX) return "text";
  // A question over a picture leaves the picture its room. One word over a picture stays big.
  const question = /<img\b/i.test(html) && plainText(html).includes(" ");
  // A formula on its own line is as big as a line of text, however few signs it has.
  const display = findMaths(ankiMathjax(html)).some((mark) => mark.kind === "display" || mark.kind === "dollars");
  return length > WORD_MAX || question || display ? "line" : "word";
}
