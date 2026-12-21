import type { ReadNoteType } from "../apkg/types";

export type NoteKind = "basic" | "reversed" | "cloze" | "other";

/** Anki's own numbers for the stock note types (`originalStockKind`). 0 means the file does not say. */
const STOCK = { basic: 1, basicAndReversed: 2, basicOptionalReversed: 3, basicTyping: 4, cloze: 5, imageOcclusion: 6 };
const BASIC_STOCK = [STOCK.basic, STOCK.basicAndReversed, STOCK.basicOptionalReversed, STOCK.basicTyping];

/** Templates banki cannot run: scripts, LaTeX and text-to-speech. */
const NEEDS_MORE = /<script|\[latex\]|\[\$|\{\{tts /i;

/**
 * The kind of a note type, stored with the note. An "Update it" compares it, to skip a note whose type changed.
 * What one card shows and edits comes from its templates, read each time (`../sides.ts`), not from this. Old files do not name the stock type,
 * so a plain two-field type counts as basic.
 */
export function noteKindOf(type: ReadNoteType): NoteKind {
  if (type.source.originalStockKind === STOCK.imageOcclusion) return "other";
  if (type.templates.some((t) => NEEDS_MORE.test(t.front) || NEEDS_MORE.test(t.back))) return "other";
  if (type.kind === "cloze") return "cloze";
  const stock = type.source.originalStockKind;
  const basic = BASIC_STOCK.includes(stock) || (stock === 0 && type.fields.length === 2);
  if (!basic) return "other";
  if (type.templates.length === 1) return "basic";
  return type.templates.length === 2 ? "reversed" : "other";
}
