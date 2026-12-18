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

const decodeEntities = (text: string) =>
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

const SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const IMG_START = /<img\b/gi;
const SOUND_START = "[sound:";

/**
 * Media names a note field uses: `<img src="...">` and `[sound:...]`, as the file
 * names would be written in the media map (not checked with `safeMediaName`).
 * Remote and inline sources are skipped. The scan walks the text once and never
 * backtracks over the rest of the field, so a hostile field cannot make it slow.
 */
export function mediaNamesIn(field: string): string[] {
  const raw: string[] = [];

  let tagEnd = 0;
  for (const start of field.matchAll(IMG_START)) {
    // A start inside the last tag is part of that tag, as in a browser.
    if (start.index < tagEnd) continue;
    const end = field.indexOf(">", start.index);
    if (end === -1) break;
    tagEnd = end;
    const src = SRC.exec(field.slice(start.index, end));
    if (src) raw.push(decodeEntities(src[1] ?? src[2] ?? src[3]));
  }

  for (let at = field.indexOf(SOUND_START); at !== -1; ) {
    const from = at + SOUND_START.length;
    const end = field.indexOf("]", from);
    if (end === -1) break;
    if (end > from) raw.push(field.slice(from, end));
    at = field.indexOf(SOUND_START, end);
  }

  return raw
    .filter((name) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(name))
    .map((name) => decodeUri(name).normalize("NFC"));
}
