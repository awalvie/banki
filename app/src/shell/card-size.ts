import { stripSounds } from "../engine";

/**
 * How big the front of a card is, by the length of its plain text: a word, a line, or a long text.
 * A pure function with no DOM, so the phone app can use it too.
 */
export type CardSize = "word" | "line" | "text";

const WORD_MAX = 20;
const LINE_MAX = 60;

/** The text a person reads in card text, on one line. Tags, pictures and sounds do not count. */
function plainText(html: string): string {
  return stripSounds(html)
    .replace(/<!--[\s\S]*?-->/g, "")
    // Not shown, or small text above other text.
    .replace(/<(style|script|rt|rp)\b[\s\S]*?<\/\1>/gi, "")
    // A line break or a new block parts two words. Other tags do not: "<b>a</b>b" is one word.
    .replace(/<\/?(br|hr|p|div|ul|ol|li|table|tr|td|th|pre|blockquote|h[1-6])\b[^>]*>/gi, " ")
    .replace(/<[a-z/!][^>]*>/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, "x")
    .replace(/\s+/g, " ")
    .trim();
}

/** The number of characters a person reads in card text. */
export const plainLength = (html: string): number => [...plainText(html)].length;

export function cardSize(html: string): CardSize {
  const length = plainLength(html);
  if (length > LINE_MAX) return "text";
  // A question over a picture leaves the picture its room. One word over a picture stays big.
  const question = /<img\b/i.test(html) && plainText(html).includes(" ");
  return length > WORD_MAX || question ? "line" : "word";
}
