/*
 * A typed answer against the answer of a card, and the plain words of a side (ADR 0012). Pure text, no DOM.
 *
 * Anki (ankitects/anki at fd8bcb46cefe) does this in `rslib/src/typeanswer.rs`: `strip_expected` (L142-L148) makes
 * one line of plain text, `compare_answer` (L38-L46) compares it in NFC, and `nc` leaves combining marks out
 * (`DiffNonCombining::new`, L257-L280). Differences: banki counts letters as the reader sees them (graphemes), and it
 * always forgives capitals (Anki does that only with `ci`) and repeated spaces.
 */
import { decodeEntities, stripSounds } from "./apkg/media";
import { canShow } from "./card-kind";
import type { Card } from "./engine";
import { ankiMathjax, findMaths } from "./maths";

/** Where a formula was in a line of `textLines`. */
const FORMULA = "\u0001";
/** A longer answer is not for typing. */
export const MAX_TYPED = 500;

/** The words a side shows, one item for each line with words: no tags, sound marks, pictures or ruby readings. */
export function textLines(html: string): string[] {
  let text = stripSounds(ankiMathjax(html));
  for (const mark of findMaths(text).reverse()) text = text.slice(0, mark.from) + FORMULA + text.slice(mark.to);
  text = text
    .replace(/<!--[\s\S]*?-->|<(style|script|rt|rp)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?(?:br|div|p|li|tr|hr|ul|ol)\b[^<>]*>/gi, "\n")
    .replace(/<[a-z/!](?:"[^"<]*"|[^<>"])*>/gi, "");
  return decodeEntities(text)
    .replace(/&nbsp;/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
}

/** The words to read aloud for a side. A formula is left out, and a blank is a pause. "" when there is nothing to say. */
export const speechText = (html: string): string =>
  textLines(html)
    .map((line) => line.replaceAll(FORMULA, " ").replaceAll("•••", "…").replace(/\s+/g, " ").trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join("\n");

export type AnswerToType = { answer: string; /** Anki's `nc`: accents do not count. */ nc: boolean };

/**
 * What the typed answer of a card is compared with, or null when the card gets no field. A card whose template has a
 * type box uses that field (`typed.asked`). With the switch of the deck, a cloze card uses the words of its blank and
 * another card the first line of its back. A picture, a sound or maths is not something to type.
 */
export function answerToType(card: Pick<Card, "kind" | "back" | "typed">, typeAnswer: boolean): AnswerToType | null {
  const { typed } = card;
  // A picture card asks for a box, and the words under its picture are not the answer.
  if (!canShow(card) || card.kind === "occlusion" || !(typed?.asked || typeAnswer)) return null;
  const lines = textLines(typed ? typed.answer : card.back);
  // As Anki: the lines of a field or a cloze are one line. A back of the deck's own is read to its first line.
  const answer = typed ? lines.join(" ") : (lines[0] ?? "");
  if (!answer || answer.includes(FORMULA) || answer.length > MAX_TYPED) return null;
  return { answer, nc: typed?.nc ?? false };
}

/** Does the card itself show the answer? A template can ask for a field that its back leaves out. */
export function showsAnswer(card: Pick<Card, "kind" | "front" | "back">, answer: string): boolean {
  return card.kind === "cloze" || textLines(`${card.front}\n${card.back}`).join(" ").includes(answer);
}

/** A run of letters. `ok`: it is in both texts. */
export type Letters = { text: string; ok: boolean }[];
/** A run of the typed line: letters that are right or wrong, or a hyphen for each letter that is missing. */
export type Marks = { text: string; kind: "right" | "wrong" | "missing" }[];
export type Comparison = { right: boolean; typed: Letters; expected: Letters; line: Marks };

const tidy = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();

/** The letter as it is compared. Phones type curly quotes by themselves. */
const keyOf = (letter: string, nc: boolean) =>
  (nc ? letter.normalize("NFD").replace(/\p{M}/gu, "") : letter).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

function runs(letters: string[], ok: boolean[]): Letters {
  const out: Letters = [];
  letters.forEach((letter, i) => {
    const last = out[out.length - 1];
    if (last && last.ok === ok[i]) last.text += letter;
    else out.push({ text: letter, ok: ok[i] });
  });
  return out;
}

/**
 * What you typed, with its mistakes: the one line that shows. As Anki, a hyphen stands where a letter is missing
 * (`to_tokens` in `typeanswer.rs`). Where wrong letters stand for missed ones, only the extra ones get a hyphen.
 */
function typedLine(a: string[], okA: boolean[], okB: boolean[]): Marks {
  const out: Marks = [];
  const add = (text: string, kind: Marks[number]["kind"]) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  // The right letters pair up in order. Before each pair, and at the end, is one gap.
  for (let i = 0, j = 0; i < a.length || j < okB.length; i++, j++) {
    let wrong = 0;
    for (; i < a.length && !okA[i]; i++, wrong++) add(a[i], "wrong");
    let missed = 0;
    for (; j < okB.length && !okB[j]; j++) missed++;
    if (missed > wrong) add("-".repeat(missed - wrong), "missing");
    if (i < a.length) add(a[i], "right");
  }
  return out;
}

/** A flag, or a letter with its marks, skin tone and joined emoji. */
const LETTER = /[\u{1F1E6}-\u{1F1FF}]{2}|\P{M}(?:\p{M}|[\u{1F3FB}-\u{1F3FF}]|\u200d\P{M})*/gu;

/**
 * The letters as the reader sees them. The phone's JavaScript has no Segmenter, so it has the simple rule of `LETTER`.
 * The Segmenter is made here and not when the file loads: making it would fail there.
 */
function lettersOf(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return text.match(LETTER) ?? [];
  return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
}

/** Compare letter by letter. null when nothing is typed. */
export function compareAnswer(expected: string, typed: string, { nc = false } = {}): Comparison | null {
  if (!tidy(typed)) return null;
  const letters = (text: string) => lettersOf(tidy(text)).slice(0, 2 * MAX_TYPED);
  const a = letters(typed);
  const b = letters(expected);
  const ka = a.map((l) => keyOf(l, nc));
  const kb = b.map((l) => keyOf(l, nc));
  // The longest common run of letters, in order: common[i][j] is its length for what is left from i and j.
  const common = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i][j] = ka[i] === kb[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const okA = a.map(() => false);
  const okB = b.map(() => false);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (ka[i] === kb[j]) {
      okA[i++] = true;
      okB[j++] = true;
    } else if (common[i + 1][j] >= common[i][j + 1]) i++;
    else j++;
  }
  return { right: okA.every(Boolean) && okB.every(Boolean), typed: runs(a, okA), expected: runs(b, okB), line: typedLine(a, okA, okB) };
}
