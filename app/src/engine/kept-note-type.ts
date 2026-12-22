import type { ReadNoteType } from "./apkg/types";

/** Anki's note type as banki keeps it in `note.source`, so an export can write it back. The import writes it, the export reads it. */
export interface KeptNoteType {
  id: number;
  name: string;
  kind: "normal" | "cloze";
  fields: string[];
  templates: { name: string; front: string; back: string }[];
  css: string;
  originalStockKind: number;
  /** Protobuf from a new file, JSON text from an old one. */
  config: Uint8Array;
}

const base64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
const unbase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const encodeKeptNoteType = (type: ReadNoteType): string => write(type, type.source);

/** The same text for a note type that banki wrote itself. */
export const keptNoteTypeText = (type: KeptNoteType): string => write(type, type);

const write = (type: Pick<KeptNoteType, "id" | "name" | "kind" | "fields" | "templates" | "css">, source: Pick<KeptNoteType, "originalStockKind" | "config">): string =>
  JSON.stringify({
    id: type.id,
    name: type.name,
    kind: type.kind,
    fields: type.fields,
    templates: type.templates,
    css: type.css,
    originalStockKind: source.originalStockKind,
    config: base64(source.config),
  });

export function decodeKeptNoteType(source: string): KeptNoteType {
  const kept = JSON.parse(source);
  kept.config = unbase64(kept.config);
  return kept;
}

/** The parts of a note type that can name media files: the CSS and every template. */
export const noteTypeTexts = ({ css, templates }: Pick<KeptNoteType, "css" | "templates">): string[] => [css, ...templates.flatMap((t) => [t.front, t.back])];
