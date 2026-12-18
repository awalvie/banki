import type { NoteKind } from "./import/note-kind";

export type CardKind = NoteKind;

/** banki shows every kind but "other" (image occlusion, scripts, LaTeX, text to speech). */
export const canShow = (card: { kind: CardKind }): boolean => card.kind !== "other";
/** banki edits only basic and reversed cards. A cloze card shows, read-only. */
export const canEdit = (card: { kind: CardKind }): boolean => card.kind === "basic" || card.kind === "reversed";
