import { CLOZE_TYPE } from "../cloze-type";
import type { KeptNoteType } from "../kept-note-type";
import { LATEX_POST, LATEX_PRE } from "./anki-schema";
import { IMAGE_OCCLUSION_KIND, occlusionFields } from "../occlusion-type";
import { message, messageField, optionalUintField, textField, uintField } from "./protobuf-write";

const STOCK_ID = 1_700_000_000_001;
const STOCK_CSS = ".card {\n    font-family: arial;\n    font-size: 20px;\n    line-height: 1.5;\n    text-align: center;\n    color: black;\n    background-color: white;\n}\n";

const STOCK_REVERSED_ID = 1_700_000_000_002;

const side = (name: string, question: string, answer: string) => ({ name, front: `{{${question}}}`, back: `{{FrontSide}}\n\n<hr id=answer>\n\n{{${answer}}}` });

/**
 * A note that banki made itself has no kept type. It gets a plain one with the note's own field names:
 * Anki's stock "Basic", or "Basic (and reversed card)" (`rslib/src/notetype/stock.rs`) for a two-way note.
 */
export function stockNoteType(fieldNames: string[], reversed = false): KeptNoteType {
  const [first, second = first] = fieldNames;
  return {
    id: reversed ? STOCK_REVERSED_ID : STOCK_ID,
    name: reversed ? "Basic (and reversed card)" : "Basic",
    kind: "normal",
    fields: fieldNames,
    templates: [side("Card 1", first, second), ...(reversed ? [side("Card 2", second, first)] : [])],
    css: STOCK_CSS,
    // `OriginalStockKind` (`proto/anki/notetypes.proto`): 2 is Basic (and reversed card).
    originalStockKind: reversed ? 2 : 0,
    config: new Uint8Array(),
  };
}

const KIND_CLOZE = 1;
const JSON_OPEN = 0x7b;

/** The fields of an old JSON model that matter here (`rslib/src/notetype/schema11.rs` `NotetypeSchema11`, L41-70). */
interface LegacyModel {
  sortf?: number;
  latexPre?: string;
  latexPost?: string;
  latexsvg?: boolean;
}

/**
 * `notetypes.config`, protobuf `Notetype.Config` (`proto/anki/notetypes.proto` L53-78).
 * A note type from a new file keeps its own bytes. One from an old file is JSON: it is turned into
 * the protobuf the way Anki turns it on upgrade, `impl From<NotetypeSchema11> for Notetype`
 * (`rslib/src/notetype/schema11.rs` L98-121): kind, sort field, css, latex, original stock kind.
 * Left out: `reqs` (Anki works them out again) and the unknown keys of the JSON.
 */
export function noteTypeConfig(type: KeptNoteType): Uint8Array {
  if (type.config.length > 0 && type.config[0] !== JSON_OPEN) return type.config;
  const model: LegacyModel = type.config.length > 0 ? JSON.parse(new TextDecoder().decode(type.config)) : {};
  return message(
    uintField(1, type.kind === "cloze" ? KIND_CLOZE : 0),
    uintField(2, model.sortf ?? 0),
    textField(3, type.css),
    textField(5, model.latexPre ?? LATEX_PRE),
    textField(6, model.latexPost ?? LATEX_POST),
    uintField(7, model.latexsvg ? 1 : 0),
    uintField(9, type.originalStockKind),
  );
}

/** `fields.config`, protobuf `Notetype.Field.Config` (L80-93). Font and size are Anki's defaults for a field (`schema11.rs` L271-286). */
export const fieldConfig = (tag?: number): Uint8Array =>
  message(textField(3, "Arial"), uintField(4, 20), ...(tag === undefined ? [] : [optionalUintField(10, tag), ...(tag < COMMENTS ? [uintField(11, 1)] : [])]));

/** `ImageOcclusionField.COMMENTS`, the one field Anki lets you delete (`image_occlusion/notetype.rs`). */
const COMMENTS = 4;

/**
 * The tag of each field of an image occlusion type, or of banki's Cloze type, by which Anki finds the fields (`ImageOcclusionField`:
 * Occlusions 0, Image 1, Header 2, Back Extra 3, Comments 4). undefined for any other field and type.
 */
export function fieldTags(type: KeptNoteType): (number | undefined)[] {
  // `ClozeField`: Text 0, Back Extra 1. Only for the type banki makes: an imported one keeps no field config.
  if (type.id === CLOZE_TYPE.id) return type.fields.map((_, i) => i);
  if (type.originalStockKind !== IMAGE_OCCLUSION_KIND) return type.fields.map(() => undefined);
  const { occlusion, image, header, extra } = occlusionFields(type);
  const roles = [occlusion, image, header[0], extra[0]];
  const comments = type.fields.findIndex((_, i) => !roles.includes(i));
  return type.fields.map((_, i) => (roles.includes(i) ? roles.indexOf(i) : i === comments ? COMMENTS : undefined));
}

/** `templates.config`, protobuf `Notetype.Template.Config` (L96-108): the two formats banki keeps. */
export const templateConfig = (t: { front: string; back: string }): Uint8Array => message(textField(1, t.front), textField(2, t.back));

/** The `decks.common` and `decks.kind` bytes of a normal deck on deck options 1 (`proto/anki/decks.proto` L52-72). */
export const DECK_COMMON = message(uintField(1, 1), uintField(2, 1));
export const DECK_KIND = message(messageField(1, uintField(1, 1)));
