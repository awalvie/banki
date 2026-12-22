import type { NoteKind } from "./import/note-kind";

/** "occlusion" is a picture with hidden parts. The stored note kind of one is "other" (ADR 0009). */
export type CardKind = NoteKind | "occlusion";

/** banki shows every kind but "other" (scripts, LaTeX that needs more than maths, text to speech, templates it cannot read). */
export const canShow = (card: { kind: CardKind }): boolean => card.kind !== "other";
/** Can any side of the card be edited? A side made of more than one field cannot. A cloze card has no side to edit: its editor writes the fields (ADR 0016). */
export const canEdit = (card: { editable: { front: string | null; back: string | null } }): boolean => card.editable.front !== null || card.editable.back !== null;
