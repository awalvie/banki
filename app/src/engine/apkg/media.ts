import { BrokenFile } from "./errors";
import { Budget, inflateZstd } from "./limits";
import { decodeMessage, MEDIA_ENTRIES_ENTRY, MEDIA_ENTRY_NAME, repeatedBytes, textField } from "./protobuf";
import { utf8 } from "./util";

/** The zip entry name and the file name for each media file, in map order. */
export interface MediaMapEntry {
  zipName: string;
  name: string;
}

/**
 * A media name is one plain file name. Anki NFC-normalises names and refuses
 * paths. A name that fails is dropped from the map, and a note that uses it counts
 * as missing. Whoever writes media out (disk, database) must check the name again.
 */
export function safeMediaName(name: string): string | null {
  const normal = name.normalize("NFC");
  return normal === "" || /[/\\\0]|\.\./.test(normal) ? null : normal;
}

/** Old files: JSON `{"0": "cat.jpg"}`. The key is the zip entry name. Values that are not strings are skipped. */
export function readLegacyMediaMap(map: Uint8Array): MediaMapEntry[] {
  let json: unknown;
  try {
    json = JSON.parse(utf8.decode(map));
  } catch (cause) {
    throw new BrokenFile("The media list is damaged.", { cause });
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new BrokenFile("The media list is damaged.");
  }
  return Object.entries(json).flatMap(([zipName, value]) => {
    const name = typeof value === "string" ? safeMediaName(value) : null;
    return name ? [{ zipName, name }] : [];
  });
}

/** New files: zstd of a protobuf. File number `i` of the list is in the zip entry `i`. */
export function readModernMediaMap(map: Uint8Array, budget: Budget): MediaMapEntry[] {
  const entries = repeatedBytes(decodeMessage(inflateZstd(map, budget)), MEDIA_ENTRIES_ENTRY);
  return entries.flatMap((entry, i) => {
    const name = safeMediaName(textField(decodeMessage(entry), MEDIA_ENTRY_NAME));
    return name ? [{ zipName: String(i), name }] : [];
  });
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export const decodeEntities = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : undefined;
    if (code === undefined) return NAMED_ENTITIES[String(name).toLowerCase()] ?? all;
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

const decodeUri = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The one way a media name is read from card text: trimmed, percent codes decoded, Unicode in NFC. Import, cleanup, review and replay all use it. */
export const mediaName = (raw: string): string => decodeUri(raw.trim()).normalize("NFC");

const SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const IMG_START = /<img\b/gi;
const SOUND_START = "[sound:";

const isRemote = (name: string) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(name);

/** Each `[sound:name]` mark in the text: where it starts and ends, and the name inside as written. */
function* soundMarks(text: string): Generator<{ start: number; end: number; raw: string }> {
  for (let at = text.indexOf(SOUND_START); at !== -1; ) {
    const from = at + SOUND_START.length;
    const close = text.indexOf("]", from);
    if (close === -1) return;
    if (close > from) yield { start: at, end: close + 1, raw: text.slice(from, close) };
    at = text.indexOf(SOUND_START, close);
  }
}

/** The text without its `[sound:...]` marks. */
export function stripSounds(text: string): string {
  let out = "";
  let from = 0;
  for (const { start, end } of soundMarks(text)) {
    out += text.slice(from, start);
    from = end;
  }
  return out + text.slice(from);
}

/**
 * Media names a note field uses, as `mediaName` reads them: `<img src="...">` for images and
 * `[sound:...]` for sounds (not checked with `safeMediaName`). Remote and inline sources are skipped.
 * The scan walks the text once and never backtracks over the rest of the field, so a hostile field cannot make it slow.
 */
export function mediaRefs(field: string): { images: string[]; sounds: string[] } {
  const images: string[] = [];
  let tagEnd = 0;
  for (const start of field.matchAll(IMG_START)) {
    // A start inside the last tag is part of that tag, as in a browser.
    if (start.index < tagEnd) continue;
    const end = field.indexOf(">", start.index);
    if (end === -1) break;
    tagEnd = end;
    const src = SRC.exec(field.slice(start.index, end));
    if (src) images.push(decodeEntities(src[1] ?? src[2] ?? src[3]));
  }
  const sounds = [...soundMarks(field)].map((m) => m.raw);
  const keep = (raw: string[]) => raw.filter((name) => !isRemote(name)).map(mediaName);
  // Anki decodes the entities of a sound name too (rslib `card_rendering/writer.rs` L153-L155).
  return { images: keep(images), sounds: keep(sounds.map(decodeEntities)) };
}

/** Every media name a field uses, images first. */
export function mediaNamesIn(field: string): string[] {
  const { images, sounds } = mediaRefs(field);
  return [...images, ...sounds];
}

const REFERENCES = [
  /(?:src|srcset|data|poster|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi,
  /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s()"']+))\s*\)/gi,
  /@import\s+(?:"([^"]*)"|'([^']*)')/gi,
];

/**
 * Every name that a note field, a card template or CSS may use: what `mediaNamesIn` finds, and also `src`, `poster`,
 * `data`, `href` and `srcset` of any tag, CSS `url()` and `@import`. Cleanup and export use it, so it keeps too much
 * rather than too little. Import and review do not: they count only what banki shows.
 */
export function mediaKeptBy(text: string): string[] {
  const names = new Set(mediaNamesIn(text));
  for (const read of new Set([text, decodeEntities(text)])) {
    for (const value of referencesIn(read, REFERENCES)) for (const name of namesIn(value)) names.add(name);
  }
  return [...names];
}

const referencesIn = (text: string, patterns: RegExp[]): string[] =>
  patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1] ?? match[2] ?? match[3]));

/** The names one address can mean: the whole value, and each entry of a list such as `srcset`. Also without `?v=2` or a leading `./`. */
function namesIn(value: string): string[] {
  const parts = [value, ...value.split(",").map((p) => p.trim().split(/\s+/)[0])];
  return parts.flatMap((part) => [part, part.replace(/^\.\//, "").replace(/[?#].*$/, "")]).flatMap((raw) => [mediaName(raw), raw.trim().normalize("NFC")]);
}

/**
 * The file addresses a note type builds from fields: `src="{{File}}"`, `[sound:{{Clip}}]`,
 * `src="flag-{{Code}}.png"`. Each is a list where the odd entries are field names. A field's value then names a
 * file, though nothing in the field says so.
 */
export function fieldAddresses(templates: string[]): string[][] {
  return templates.flatMap((template) => {
    const fields: string[] = [];
    const marked = template.replace(/\{\{([^{}]*)\}\}/g, (_, handle: string) => {
      const tag = handle.trim();
      if (/^[#^/]/.test(tag)) return "";
      return `\u0001${fields.push(tag.slice(tag.lastIndexOf(":") + 1)) - 1}\u0001`;
    });
    return referencesIn(marked, [...REFERENCES, /\[sound:([^\]]*)\]/g])
      .filter((address) => address.includes("\u0001"))
      .map((address) => address.split("\u0001").map((part, i) => (i % 2 === 1 ? fields[Number(part)] : part)));
  });
}

/** The media names that `fieldAddresses` make with the field values of one note. Also each value alone: to keep too much is better. */
export function mediaKeptByFields(addresses: string[][], fieldNames: string[], values: string[]): string[] {
  const value = (field: string) => decodeEntities((values[fieldNames.indexOf(field)] ?? "").replace(/<[^<>]*>/g, "")).trim();
  return addresses.flatMap((address) => [
    ...namesIn(address.map((part, i) => (i % 2 === 1 ? value(part) : part)).join("")),
    ...address.filter((_, i) => i % 2 === 1).flatMap((field) => namesIn(value(field))),
  ]);
}

/**
 * The field with every media name in `renames` written as its new name, in `<img src>` and `[sound:]`.
 * Names are read as `mediaRefs` reads them. Anki does the same when it renames a clashing file
 * (`rslib/src/import_export/package/apkg/import/notes.rs` L484-508, `munge_media`).
 */
export function renameMediaIn(field: string, renames: Map<string, string>): string {
  let text = "";
  let from = 0;
  for (const { start, end, raw } of soundMarks(field)) {
    const to = renames.get(mediaName(decodeEntities(raw)));
    if (to === undefined) continue;
    text += `${field.slice(from, start)}[sound:${to.replaceAll("&", "&amp;")}]`;
    from = end;
  }
  text += field.slice(from);

  let out = "";
  from = 0;
  let tagEnd = 0;
  for (const start of text.matchAll(IMG_START)) {
    if (start.index < tagEnd) continue;
    const end = text.indexOf(">", start.index);
    if (end === -1) break;
    tagEnd = end;
    const src = SRC.exec(text.slice(start.index, end));
    if (!src) continue;
    const raw = src[1] ?? src[2] ?? src[3];
    const to = renames.get(mediaName(decodeEntities(raw)));
    if (to === undefined) continue;
    const at = start.index + src.index + src[0].lastIndexOf(raw);
    out += text.slice(from, at) + to;
    from = at + raw.length;
  }
  return out + text.slice(from);
}
