/** Card fields are HTML. This is the one way plain text goes in: the editor and a pasted list both use it. */

export const SOUND = /(\[sound:[^\]]*\])/;

/** Sound marks are not text: they pass through both ways untouched. */
export const outsideSounds = (text: string, change: (part: string) => string) => text.split(SOUND).map((part, i) => (i % 2 ? part : change(part))).join("");

const escapeLine = (line: string) =>
  outsideSounds(line, (part) =>
    part.replace(/\t/g, " ").replace(/ {2}/g, " \u00a0").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\u00a0", "&nbsp;"),
  ).replace(/^ /, "&nbsp;");

/** The stored form of plain text: trimmed, escaped, a line break as `<br>`. */
export const textToField = (text: string): string => text.trim().split(/\r?\n/).map(escapeLine).join("<br>");
