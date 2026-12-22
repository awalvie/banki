/**
 * Reads a list of cards from text: a paste, or a .csv, .tsv or .txt file (an Anki text export too).
 * Pure: no DOM and no storage, so the phone app can use it. The rules are in docs/design/DESIGN.md
 * ("Lists"), and the facts about Anki's header lines in docs/research-apkg.md.
 */
import { textToField } from "../field-html";

/** A card a list makes. `front` and `back` are stored fields (HTML). */
export type ListCard = { front: string; back: string; tags: string[] };

/** `header`: the first line names the columns. `comment`: a `#` line in an Anki text file. */
export type SkipReason = "no-front" | "no-back" | "header" | "comment";

/** A line that makes no card. `line` counts from 1. `text` is the line as written, cut short. */
export type SkippedLine = { line: number; text: string; why: SkipReason };

export type ParsedList = {
  cards: ListCard[];
  skipped: SkippedLine[];
  /** The deck name an Anki file gives (`#deck:`, or one name in its deck column). */
  deckName: string | null;
  /** How many decks the deck column names. */
  deckCount: number;
};

const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

const fromCodes = (count: number, code: (i: number) => number) => {
  let out = "";
  for (let at = 0; at < count; at += 8192) {
    const chunk: number[] = [];
    for (let i = at; i < Math.min(count, at + 8192); i++) chunk.push(code(i));
    out += String.fromCharCode(...chunk);
  }
  return out;
};

/**
 * The text of a file: UTF-8, UTF-16 with a byte order mark, or else Windows-1252 (an older Excel).
 * null when the file is not text (a zip, such as .xlsx, or anything with a zero byte).
 */
export function decodeList(bytes: Uint8Array): string | null {
  const [a, b] = bytes;
  let text: string;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    const big = a === 0xfe;
    text = fromCodes((bytes.length - 2) >> 1, (i) => {
      const [first, second] = [bytes[2 + 2 * i], bytes[3 + 2 * i]];
      return big ? (first << 8) | second : (second << 8) | first;
    });
  } else {
    if (a === 0x50 && b === 0x4b && bytes[2] === 3) return null;
    text = new TextDecoder().decode(bytes);
    // A byte that is not UTF-8 reads as U+FFFD. A file that holds U+FFFD itself is rare enough to read the same way.
    if (text.includes("\ufffd")) text = fromCodes(bytes.length, (i) => (bytes[i] >= 0x80 && bytes[i] < 0xa0 ? CP1252.charCodeAt(bytes[i] - 0x80) : bytes[i]));
  }
  return text.includes("\0") ? null : text.replace(/^\ufeff/, "");
}

type Row = { cells: string[]; line: number; raw: string };

/** The rows of text split at `sign`. A cell that starts with a quote and ends with one, at the end of the cell, is read as CSV does. */
function split(text: string, sign: string): Row[] {
  const rows: Row[] = [];
  const spaces = (at: number) => {
    while (sign !== " " && text[at] === " ") at++;
    return at;
  };
  const endsCell = (at: number) => at >= text.length || text[at] === sign || text[at] === "\n";
  /** The quoted cell that starts at `at`, or null when the quote is only part of the text. */
  const quoted = (at: number) => {
    const open = spaces(at);
    if (text[open] !== '"') return null;
    for (let q = text.indexOf('"', open + 1); q >= 0; q = text.indexOf('"', q + 2)) {
      if (text[q + 1] === '"') continue;
      const end = spaces(q + 1);
      return endsCell(end) ? { cell: text.slice(open + 1, q).replaceAll('""', '"'), end } : null;
    }
    return null;
  };

  let at = 0;
  let line = 1;
  while (at < text.length) {
    const start = at;
    const cells: string[] = [];
    for (;;) {
      const found = quoted(at);
      if (found) {
        cells.push(found.cell);
        at = found.end;
      } else {
        let end = at;
        while (!endsCell(end)) end++;
        cells.push(text.slice(at, end));
        at = end;
      }
      if (text[at] !== sign || at >= text.length) break;
      at++;
    }
    const raw = text.slice(start, at);
    rows.push({ cells, line, raw });
    line += raw.split("\n").length;
    at++;
  }
  return rows;
}

const lines = (text: string): Row[] => text.split("\n").map((raw, i) => ({ cells: [raw], line: i + 1, raw }));

const DASH = /\s[-–—](\s|$)/;
/** "word - meaning": two cells, split at the first dash with space around it. */
const splitDash = (text: string): Row[] =>
  lines(text).map((row) => {
    const at = DASH.exec(row.raw);
    return at ? { ...row, cells: [row.raw.slice(0, at.index), row.raw.slice(at.index + at[0].length)] } : row;
  });

const blank = (row: Row) => row.cells.every((c) => c.trim() === "");
const hits = (rows: Row[]) => rows.filter((r) => r.cells.length > 1 && !blank(r)).length;

/** A sentence with a comma: the comma has a space after it, and the line ends as a sentence does. */
const PROSE = /, .*[.!?…]["'”’)]?\s*$/;

/**
 * The rows, split at the sign the list uses. A tab on half of the lines wins. Then comes the sign on the
 * most lines, of a semicolon, a dash (each on half of the lines) and a comma. A comma is in much plain text, so
 * it counts only on 8 lines of 10 that are not sentences, or in a .csv file. Last: any tab at all.
 */
function rowsOf(text: string, name: string): Row[] {
  const tab = split(text, "\t");
  const total = tab.filter((r) => !blank(r)).length;
  const tabs = hits(tab);
  if (tabs > 0 && tabs * 2 >= total) return tab;
  const file = /\.(csv|tsv)$/i.exec(name)?.[1].toLowerCase();
  const semi = split(text, ";");
  const comma = split(text, ",");
  const commas = comma.filter((r) => r.cells.length > 1 && !blank(r));
  const commaIsOne = file === "csv" || (commas.length >= total * 0.8 && commas.filter((r) => PROSE.test(r.raw)).length * 2 < commas.length);
  const options: [Row[], number][] = [[semi, hits(semi)]];
  // A dash is for lists you write, not for files of columns.
  if (!file) {
    const dash = splitDash(text);
    options.push([dash, hits(dash)]);
  }
  const found: [Row[], number][] = options.filter(([, n]) => n > 0 && (file !== undefined || n * 2 >= total));
  if (commaIsOne && commas.length > 0) found.push([comma, commas.length]);
  // A sort keeps the order of equals: semicolon, dash, comma.
  found.sort((x, y) => y[1] - x[1]);
  return found[0]?.[0] ?? (tabs > 0 ? tab : lines(text));
}

const KNOWN = ["separator", "html", "tags", "columns", "notetype", "deck", "notetype column", "deck column", "tags column", "guid column", "match scope", "if matches"];
const SIGNS: Record<string, string> = { comma: ",", semicolon: ";", tab: "\t", space: " ", pipe: "|", colon: ":" };

/** The `#key:value` lines at the top of an Anki text file, and the text after them. */
function ankiHeader(text: string) {
  const header = new Map<string, string>();
  let rest = text;
  let count = 0;
  for (;;) {
    const end = rest.indexOf("\n");
    const match = /^#([a-z ]+):(.*)$/i.exec(end < 0 ? rest : rest.slice(0, end));
    const key = match?.[1].trim().toLowerCase();
    if (!key || !KNOWN.includes(key)) return { header, rest, count };
    header.set(key, match![2]);
    rest = end < 0 ? "" : rest.slice(end + 1);
    count++;
  }
}

/** The sign a `#separator:` line names: a word, or the sign itself. */
function separatorOf(value: string | undefined): string | null {
  if (value === undefined) return null;
  const word = /^\s*([a-z]+)/i.exec(value)?.[1].toLowerCase();
  return (word && SIGNS[word]) || (Object.values(SIGNS).includes(value[0]) ? value[0] : null);
}

const COLUMN_NAMES = ["front", "back", "term", "definition", "word", "meaning", "translation", "question", "answer", "english", "norwegian", "norsk", "engelsk"];
/** "Front, Back" or "Norwegian, English": both of the first two cells name a column, and not the same one. */
function isColumnNames([a = "", b = ""]: string[]) {
  const [first, second] = [a.trim().toLowerCase(), b.trim().toLowerCase()];
  // "back" first is a word, not a column: the front comes first.
  return first !== second && first !== "back" && first !== "answer" && COLUMN_NAMES.includes(first) && COLUMN_NAMES.includes(second) && !(first === "word" && second === "ord");
}

const SHOWN = 80;
const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** The first line of banki's own CSV file (ADR 0013), with the sign a spreadsheet may have put between its cells. */
const OWN_HEADER = /^"?front"?([,;\t])"?back"?\1"?tags"?\1"?deck"?(\n|$)/i;

/** Cards from a list. `name` is the file's name, when the text came from a file. */
export function parseList(input: string, { name = "" }: { name?: string } = {}): ParsedList {
  const text = input.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const { header, rest, count } = ankiHeader(text);
  const own = count === 0 ? OWN_HEADER.exec(rest)?.[1] : undefined;
  const sign = own ?? separatorOf(header.get("separator"));
  const rows = sign ? split(rest, sign) : rowsOf(rest, name);
  const anki = count > 0;
  const html = /^\s*true/i.test(header.get("html") ?? "");
  const column = (key: string) => (Number.parseInt(header.get(key) ?? "", 10) || 0) - 1;
  const deckAt = own ? 3 : column("deck column");
  const tagsAt = own ? 2 : column("tags column");
  const notCard = new Set([deckAt, tagsAt, column("guid column"), column("notetype column")]);
  const allTags = words(header.get("tags") ?? "");
  const field = (cell: string) => (html ? cell.trim() : textToField(cell));

  const cards: ListCard[] = [];
  const skipped: SkippedLine[] = [];
  const decks = new Set<string>();
  let first = true;
  const filled = rows.filter((r) => !blank(r));
  for (const { cells, line, raw } of filled) {
    const skip = (why: SkipReason) => skipped.push({ line: line + count, text: raw.trim().slice(0, SHOWN), why });
    if (anki && raw.startsWith("#")) {
      skip("comment");
      continue;
    }
    if (first) {
      first = false;
      if (!anki && filled.length > 1 && isColumnNames(cells)) {
        skip("header");
        continue;
      }
    }
    const deck = deckAt >= 0 ? cells[deckAt]?.trim() : "";
    const [front = "", ...others] = cells.filter((_, i) => !notCard.has(i)).map((c) => c.trim());
    const back = others.filter(Boolean);
    if (!front) skip("no-front");
    else if (back.length === 0) skip("no-back");
    else {
      if (deck) decks.add(deck);
      cards.push({ front: field(front), back: back.map(field).join("<br>"), tags: [...new Set([...allTags, ...words(cells[tagsAt] ?? "")])] });
    }
  }

  const named = header.get("deck")?.trim() || (decks.size === 1 ? [...decks][0] : "");
  // A sub-deck "Norsk::Verb" gives its own part. A number is Anki's id, not a name.
  const deckName = /^\d*$/.test(named) ? null : (named.split("::").at(-1) ?? null);
  return { cards, skipped, deckName, deckCount: decks.size };
}
