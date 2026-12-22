/**
 * A deck as a CSV file (ADR 0013): front, back, tags, deck. The text of a side is what the card says, as plain
 * text. Pictures and sounds do not go along. The list import reads the file back.
 */
import { ankiMathjax, stripSounds, type DeckRowOfCard } from "../engine";
import { decode } from "./field-text";

/** Tags that start and end a line. */
const BLOCK = /^<\/?(?:address|article|aside|blockquote|caption|center|dd|details|div|dl|dt|figure|figcaption|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|tfoot|thead|tr|ul)\b/i;
const TAG = /(<!--[\s\S]*?-->|<[a-z!/?](?:"[^"]*"|'[^']*'|[^<>"'])*>?)/i;

/** The words of a side, with its lines. */
export function plainText(html: string): string {
  const source = stripSounds(ankiMathjax(html))
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, "")
    // A reading goes in brackets, as Anki writes it.
    .replace(/<rt>([\s\S]*?)<\/rt>/gi, "[$1]");
  // Text with no tags was typed as text: its line breaks count.
  const typed = source.search(TAG) < 0;
  const lines: string[] = [""];
  let pre = 0;
  /** Is there preformatted text, whose spaces count? */
  const hasPre = /<pre\b/i.test(source);
  // With one group, split gives text and tags in turn.
  source.split(new RegExp(TAG, "gi")).forEach((part, i) => {
    if (i % 2 === 0) {
      lines[lines.length - 1] += typed || pre > 0 ? part.replace(/\r\n?/g, "\n") : part.replace(/[ \t\r\n\f]+/g, " ");
    } else if (/^<br/i.test(part)) lines.push("");
    else if (BLOCK.test(part)) {
      if (/^<pre/i.test(part)) pre++;
      if (/^<\/pre/i.test(part)) pre--;
      if (lines[lines.length - 1].trim() !== "") lines.push("");
    } else if (/^<t[dh]\b/i.test(part)) lines[lines.length - 1] += " ";
  });
  // `textToField` writes two spaces as " &nbsp;" and a space at the start of a line as "&nbsp;". This reads them back.
  // A browser shows a run of spaces in formatted text as one, and none at the ends of a line.
  const shown = typed || hasPre ? lines : lines.map((line) => line.replace(/ {2,}/g, " ").replace(/^ | $/g, ""));
  return shown.map((line) => decode(line).replace(/ \u00a0/g, "  ").replace(/^\u00a0/, " ")).join("\n").trim();
}

/** A spreadsheet can run a cell that starts like this as a formula. A plain number such as -5 is only a number. */
const FORMULA = /^[=+\-@＝＋－＠]/;
const NUMBER = /^-\d+([.,]\d+)?$/;

/** One cell, always in quotes. A tab before a formula sign keeps it text in a spreadsheet, and the list import drops the tab. */
const cell = (text: string) => `"${(FORMULA.test(text) && !NUMBER.test(text) ? `\t${text}` : text).replaceAll('"', '""')}"`;

export const CSV_HEADER = "front,back,tags,deck";

/** The file, with a byte order mark: without it Excel reads "å" wrong. */
export function csvOf(rows: DeckRowOfCard[]): string {
  // A picture card gives its title and note. One with neither has nothing to put in a row (ADR 0009).
  const lines = rows.filter((r) => !r.occlusion || r.front !== "" || r.back !== "").map((r) => [plainText(r.front), plainText(r.back), r.tags.join(" "), r.deck].map(cell).join(","));
  return `\ufeff${[CSV_HEADER, ...lines].join("\r\n")}\r\n`;
}

/** Do the sides hold a picture or a sound, which the file leaves behind? */
export const hasMedia = (rows: DeckRowOfCard[]) => rows.some((r) => r.occlusion !== undefined || /<img\b|\[sound:/i.test(r.front + r.back));
