import { SOUND, textToField } from "../engine/field-html";

/** Card fields are HTML. These turn a plain field into what you type, and back. */

const TAG = /<[a-z!/?][^>]*>?/gi;
/** The only tags a plain field has: line breaks, with no attributes. */
const BREAK_TAG = /^(<br\s*\/?>|<\/?(div|p)\s*>)$/i;

/** Reads one entity, such as `&amp;`. A phone has no DOMParser, so it brings its own reader. */
let readEntity = (entity: string) => new DOMParser().parseFromString(entity, "text/html").body.textContent ?? entity;
export const setEntityReader = (read: typeof readEntity) => void (readEntity = read);
export const decode = (text: string) => text.replace(/&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, (entity) => readEntity(entity));

/** The lines a plain field shows, the way a browser lays out `<br>`, `<div>` and `<p>`. */
function plainLines(html: string): string[] {
  const sounds: string[] = [];
  const marked = html.split(SOUND).map((part, i) => (i % 2 ? `\u0000${sounds.push(part) - 1}\u0000` : part)).join("");
  // A field with no tags was typed as text: its line breaks count.
  const source = marked.search(TAG) < 0 ? marked.replace(/\r?\n/g, "<br>") : marked;
  const lines: string[] = [];
  let line: string | null = null;
  const end = () => {
    if (line !== null) lines.push(line.replace(/^ | $/g, ""));
    line = null;
  };
  // With one group, split gives text and tags in turn.
  source.split(/(<[a-z!/?][^>]*>?)/i).forEach((part, i) => {
    if (i % 2) {
      if (/^<br/i.test(part)) {
        line ??= "";
        end();
      } else end();
      return;
    }
    const text = part.replace(/[ \t\r\n\f]+/g, " ");
    if (text === "" || (line === null && text === " ")) return;
    line = (line ?? "") + text;
  });
  end();
  return lines.map((l) => decode(l).replace(/\u0000(\d+)\u0000/g, (_, n) => sounds[Number(n)]));
}

/**
 * A field as the editor holds it: the text you type, and the pictures and sounds before and after it, each as its
 * `<img>` tag or `[sound:]` mark.
 */
export type OpenField = { text: string; formatted: boolean; before: string[]; after: string[] };

/** A picture, a sound, a line break or a plain block tag, each with no words. The quotes keep a `>` in an attribute inside the tag. */
const FILE_OR_BREAK = /(<img\b(?:"[^"]*"|'[^']*'|[^<>"'])*>|\[sound:[^\]]*\]|<br\s*\/?>|<\/?(?:div|p)\s*>)/i;
const IMG = /^<img\b/i;
const FILE = /^(<img\b|\[sound:)/i;

/** Can these parts leave the field and take no half of a `<div>` or `<p>` with them? */
function balanced(parts: string[]): boolean {
  let open = 0;
  for (const part of parts) {
    const tag = /^<(\/?)(?:div|p)\b/i.exec(part);
    if (tag) open += tag[1] ? -1 : 1;
    if (open < 0) return false;
  }
  return open === 0;
}

/**
 * The stored field cut in three: the pictures, sounds and breaks at its start, the text, and those at its end. A
 * sound between words stays in the text. A picture between words stays where it is, and then nothing is taken out.
 */
function cutFiles(stored: string): { before: string[]; rest: string; after: string[] } {
  // With one group, split gives the text at even places and the tags at odd ones.
  const parts = stored.split(new RegExp(FILE_OR_BREAK, "gi"));
  const words = (i: number) => i % 2 === 0 && !/^(\s|&nbsp;)*$/.test(parts[i]);
  let first = 0;
  while (first < parts.length && !words(first)) first++;
  let last = parts.length;
  while (last > first && !words(last - 1)) last--;
  // With no words, every picture counts as after the text, so what you type comes first.
  if (first === parts.length) first = last = 0;
  // A run may only go whole with its blocks: give back parts to the text until it does.
  while (first > 0 && !balanced(parts.slice(0, first))) first--;
  while (last < parts.length && !balanced(parts.slice(last))) last++;
  const rest = parts.slice(first, last).join("");
  if (parts.slice(first, last).some((p) => IMG.test(p))) return { before: [], rest: stored, after: [] };
  const files = (list: string[]) => list.filter((p) => FILE.test(p));
  const before = files(parts.slice(0, first));
  const after = files(parts.slice(last));
  return before.length + after.length === 0 ? { before, rest: stored, after } : { before, rest, after };
}

/** What the editor shows for a stored field: plain text, or the source when it has formatting that a save must keep. */
export function openField(stored: string): OpenField {
  const { before, rest, after } = cutFiles(stored);
  const formatted = (rest.replace(new RegExp(SOUND, "g"), "").match(TAG) ?? []).some((tag) => !BREAK_TAG.test(tag));
  return { text: formatted ? rest : plainLines(rest).join("\n"), formatted, before, after };
}

/** The stored form of a field you typed, with its pictures and sounds, each on its own line. Source view text is stored as it is. */
export const saveField = (text: string, formatted: boolean, before: string[] = [], after: string[] = []): string =>
  [...before, formatted ? text : textToField(text), ...after].filter((part) => part !== "").join("<br>");
