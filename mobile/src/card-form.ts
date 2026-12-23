import { decodeHTML } from "entities";
import type { Card, CardText } from "../../app/src/engine";
import { formFields, type FormField } from "../../app/src/shell/editor-words";
import { openField, saveField, setEntityReader } from "../../app/src/shell/field-text";
import { openPictures, pictureParts, type EditedPicture } from "../../app/src/shell/picture-rules";

// What the card editor holds and what it writes, with the web's field rules (field-text.ts).

setEntityReader(decodeHTML);

export type Side = string;
export type Texts = Record<Side, string>;

/** The fields as the editor opens them. null: the field is read-only. */
export function openForm(fields: FormField[]): Record<Side, ReturnType<typeof openField> | null> {
  return Object.fromEntries(fields.map((f) => [f.key, f.stored === null ? null : openField(f.stored)]));
}
export type Opened = ReturnType<typeof openForm>;

/** The two fields of a card. A new card has two empty ones. */
export const openSides = (card?: Card) => openForm(formFields(card, undefined));

const each = <T>(opened: Opened, value: (side: Side) => T): Record<Side, T> => Object.fromEntries(Object.keys(opened).map((side) => [side, value(side)]));

/** The pictures that the card holds apart from the text of its fields. */
export const openedPictures = (opened: Opened) => each<EditedPicture[]>(opened, (side) => (opened[side] ? openPictures(opened[side]) : []));

export const openTexts = (opened: Opened): Texts => each(opened, (side) => opened[side]?.text ?? "");

/** What the typed texts and the pictures mean: what changed, what is missing, and what a save writes. */
export function formState(opened: Opened, texts: Texts, isNew: boolean, pictures = openedPictures(opened)) {
  const sides = Object.keys(opened);
  const were = openedPictures(opened);
  const tags = (list: EditedPicture[]) => list.map((p) => p.tag).join();
  const changed = (side: Side) => opened[side] !== null && (texts[side] !== opened[side].text || tags(pictures[side]!) !== tags(were[side]!));
  // A field of an old card that you did not touch is not checked: it is not written. A picture is enough.
  const empty = (side: Side) => texts[side]!.trim() === "" && pictures[side]!.length === 0 && (isNew || changed(side));
  // The pictures at the start and end of a field are not in its text box. They go back where they were.
  const stored = (side: Side) => saveField(texts[side]!, opened[side]?.formatted ?? false, ...pictureParts(pictures[side]!));
  const written = sides.filter((side) => opened[side] !== null && (isNew || changed(side)));
  return {
    dirty: sides.some(changed),
    empty: each(opened, empty),
    /** The line about tags goes under the last field that needs it, once. */
    formattedUnder: [...sides].reverse().find((side) => opened[side]?.formatted) ?? null,
    stored,
    /** The fields that a save writes: on a new card all of them, on an old one only the ones you changed. */
    written,
    write: (): Partial<CardText> => Object.fromEntries(written.map((side) => [side, stored(side)])),
  };
}
