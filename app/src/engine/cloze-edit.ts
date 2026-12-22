/*
 * Changes to cloze text (ADR 0016). Pure text, on the field as the editor holds it: plain text, or the HTML of a
 * field with formatting. Each change is read back with `clozeSpans`, and a change that would not read as meant is
 * not made. So text banki does not understand stays as it is.
 */
import { clozeNumbers, clozeSpans, type ClozeSpan } from "./cloze";
import { findMaths } from "./maths";

/** The number of the next blank: one more than every number in the texts and in `taken`, so no card is taken over. */
export function nextBlank(texts: string[], taken: Iterable<number> = []): number {
  return Math.max(0, ...taken, ...texts.flatMap((text) => [...clozeNumbers(text)])) + 1;
}

/** The numbers of the blanks in these texts, in order. One card for each. */
export const blankNumbers = (texts: string[]): number[] => [...new Set(texts.flatMap((text) => [...clozeNumbers(text)]))].sort((a, b) => a - b);

const VOID = /^<(?:br|img|hr|input|wbr)\b|\/>$/i;

/** Are the tags and sound marks of a piece of a field whole? Half of one in a blank breaks the card. */
function whole(text: string, from: number, to: number): boolean {
  const inside = (at: number, open: string, close: string) => at > 0 && text.lastIndexOf(open, at - 1) > text.lastIndexOf(close, at - 1);
  for (const at of [from, to]) if (inside(at, "<", ">") || inside(at, "[sound:", "]")) return false;
  const stack: string[] = [];
  for (const tag of text.slice(from, to).match(/<\/?[a-z][^<>]*>/gi) ?? []) {
    if (VOID.test(tag)) continue;
    const name = /^<\/?([a-z0-9-]+)/i.exec(tag)![1].toLowerCase();
    if (tag[1] !== "/") stack.push(name);
    else if (stack.pop() !== name) return false;
  }
  // A blank is all inside a formula or has all of it: `\( x` in a blank and `\)` out of it is no maths.
  return stack.length === 0 && findMaths(text).every((m) => to <= m.from || from >= m.to || (from <= m.from && to >= m.to) || (from >= m.bodyAt && to <= m.bodyAt + m.body.length));
}

/**
 * `text` with `from` to `to` hidden as blank `number`: `{{cN::words}}`, and where the new blank is. Spaces at the
 * ends stay outside. null: these words cannot be hidden (no words, part of another blank or of a tag, or `::`).
 */
export function hideWords(text: string, from: number, to: number, number: number): { text: string; end: number } | null {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  if (from >= to || !whole(text, from, to)) return null;
  const words = text.slice(from, to);
  const before = clozeSpans(text);
  // Not in the hint of a blank: that is not a part of what it asks.
  if (before.spans.some((s) => s.hint !== null && from < s.to - 2 && to > s.bodyEnd)) return null;
  // A `}` at the end, or `}}` in a formula, would close the blank too early. A space in TeX changes nothing.
  for (const inner of [words, `${words} `, words.replace(/\}(?=\})/g, "} "), `${words.replace(/\}(?=\})/g, "} ")} `]) {
    const mark = `{{c${number}::${inner}}}`;
    const next = text.slice(0, from) + mark + text.slice(to);
    const after = clozeSpans(next);
    const made = after.spans.find((s) => s.from === from);
    if (!made || made.to !== from + mark.length || made.hint !== null || made.numbers.join() !== String(number)) continue;
    // Every other blank is still there.
    if (after.unclosed !== before.unclosed || after.spans.length !== before.spans.length + 1) continue;
    return { text: next, end: made.to };
  }
  return null;
}

/** `text` with another hint on the blank that starts at `from`. No words: no hint. null: that hint cannot be written. */
export function setHint(text: string, from: number, hint: string): string | null {
  const before = clozeSpans(text);
  const span = before.spans.find((s) => s.from === from);
  if (!span?.tail) return null;
  const next = text.slice(0, span.bodyEnd) + (hint === "" ? "" : `::${hint}`) + text.slice(span.to - 2);
  const after = clozeSpans(next);
  const made = after.spans.find((s) => s.from === from);
  const ok = made && (made.hint ?? "") === hint && made.bodyEnd === span.bodyEnd && after.spans.length === before.spans.length && after.unclosed === before.unclosed;
  return ok ? next : null;
}

/** `text` with the blank `span` shown again: its marks and hint go, its words stay. */
export const showWords = (text: string, span: ClozeSpan): string => text.slice(0, span.from) + text.slice(span.body, span.bodyEnd) + text.slice(span.to);
