/** Card fields are HTML. These turn a plain field into what you type, and back. */

const TAG = /<[a-z!/?][^>]*>?/gi;
/** The only tags a plain field has: line breaks, with no attributes. */
const BREAK_TAG = /^(<br\s*\/?>|<\/?(div|p)\s*>)$/i;
const SOUND = /(\[sound:[^\]]*\])/;

const decoder = () => new DOMParser();
const decode = (text: string) => text.replace(/&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, (entity) => decoder().parseFromString(entity, "text/html").body.textContent ?? entity);

/** Sound marks are not text: they pass through both ways untouched. */
const outsideSounds = (text: string, change: (part: string) => string) => text.split(SOUND).map((part, i) => (i % 2 ? part : change(part))).join("");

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

/** What the editor shows for a stored field: plain text, or the source when it has formatting that a save must keep. */
export function openField(stored: string): { text: string; formatted: boolean } {
  const formatted = (stored.replace(new RegExp(SOUND, "g"), "").match(TAG) ?? []).some((tag) => !BREAK_TAG.test(tag));
  return formatted ? { text: stored, formatted } : { text: plainLines(stored).join("\n"), formatted };
}

const escapeLine = (line: string) =>
  outsideSounds(line, (part) =>
    part.replace(/\t/g, " ").replace(/ {2}/g, " \u00a0").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\u00a0", "&nbsp;"),
  ).replace(/^ /, "&nbsp;");

/** The stored form of a field you typed. Source view text is stored as it is. */
export const saveField = (text: string, formatted: boolean): string =>
  formatted ? text : text.trim().split(/\r?\n/).map(escapeLine).join("<br>");
