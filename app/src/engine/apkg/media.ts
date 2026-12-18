import { decompress } from "fzstd";
import { decodeMessage, repeatedBytes, textField } from "./protobuf";
import { BrokenFile } from "./errors";

/** The zip entry name and the file name for each media file, in map order. */
export interface MediaMapEntry {
  zipName: string;
  name: string;
}

/** Old files: JSON `{"0": "cat.jpg"}`. The key is the zip entry name. */
export function readLegacyMediaMap(map: Uint8Array): MediaMapEntry[] {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(map));
  } catch (cause) {
    throw new BrokenFile("The media list is damaged.", { cause });
  }
  return Object.entries(json as Record<string, string>).map(([zipName, name]) => ({ zipName, name }));
}

/** New files: zstd of a protobuf. File number `i` of the list is in the zip entry `i`. */
export function readModernMediaMap(map: Uint8Array): MediaMapEntry[] {
  const entries = repeatedBytes(decodeMessage(decompress(map)), 1);
  return entries.map((entry, i) => ({
    zipName: String(i),
    name: textField(decodeMessage(entry), 1),
  }));
}

/** Media names a note field uses: `<img src="...">` and `[sound:...]`. Remote and inline sources are skipped. */
export function mediaNamesIn(field: string): string[] {
  const names: string[] = [];
  for (const m of field.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    names.push(m[1] ?? m[2] ?? m[3]);
  }
  for (const m of field.matchAll(/\[sound:([^\]]+)\]/g)) names.push(m[1]);
  return names.filter((n) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(n)).map(decodeName);
}

const decodeName = (name: string) => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};
