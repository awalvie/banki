import type { NoteKind } from "./import/note-kind";

export type CardKind = NoteKind;

/** banki shows every kind but "other" (image occlusion, scripts, LaTeX that needs more than maths, text to speech, templates it cannot read). */
export const canShow = (card: { kind: CardKind }): boolean => card.kind !== "other";
/** Can any side of the card be edited? A side made of more than one field cannot, and a cloze card cannot. */
export const canEdit = (card: { editable: { front: string | null; back: string | null } }): boolean => card.editable.front !== null || card.editable.back !== null;
