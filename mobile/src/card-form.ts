import { decodeHTML } from "entities";
import type { Card, CardText } from "../../app/src/engine";
import { openField, saveField, setEntityReader } from "../../app/src/shell/field-text";
import { openPictures, pictureParts, type EditedPicture } from "../../app/src/shell/picture-rules";

// What the card editor holds and what it writes, with the web's field rules (field-text.ts).

setEntityReader(decodeHTML);

export type Side = "front" | "back";
export type Texts = Record<Side, string>;

/** The two fields of a card as the editor opens them. A new card has two empty ones. null: the side is read-only. */
export function openSides(card?: Card) {
  const editable = card?.editable ?? { front: "", back: "" };
  return {
    front: editable.front === null ? null : openField(editable.front),
    back: editable.back === null ? null : openField(editable.back),
  };
}
export type Opened = ReturnType<typeof openSides>;

/** The pictures that the card holds apart from the text of its fields. */
export const openedPictures = (opened: Opened): Record<Side, EditedPicture[]> => ({
  front: opened.front ? openPictures(opened.front) : [],
  back: opened.back ? openPictures(opened.back) : [],
});

export const openTexts = (opened: Opened): Texts => ({ front: opened.front?.text ?? "", back: opened.back?.text ?? "" });

/** What the typed texts and the pictures mean: what changed, what is missing, and what a save writes. */
export function formState(opened: Opened, texts: Texts, isNew: boolean, pictures = openedPictures(opened)) {
  const were = openedPictures(opened);
  const tags = (list: EditedPicture[]) => list.map((p) => p.tag).join();
  const changed = (side: Side) => opened[side] !== null && (texts[side] !== opened[side].text || tags(pictures[side]) !== tags(were[side]));
  // A field of an old card that you did not touch is not checked: it is not written. A picture is enough.
  const empty = (side: Side) => texts[side].trim() === "" && pictures[side].length === 0 && (isNew || changed(side));
  // The pictures at the start and end of a field are not in its text box. They go back where they were.
  const stored = (side: Side) => saveField(texts[side], opened[side]?.formatted ?? false, ...pictureParts(pictures[side]));
  return {
    dirty: changed("front") || changed("back"),
    empty: { front: empty("front"), back: empty("back") },
    /** The line about tags goes under the last field that needs it, once. */
    formattedUnder: opened.back?.formatted ? ("back" as const) : opened.front?.formatted ? ("front" as const) : null,
    /** A new card writes both fields; an old one only the ones you changed. */
    write: (): Partial<CardText> => ({
      ...((isNew || changed("front")) && { front: stored("front") }),
      ...((isNew || changed("back")) && { back: stored("back") }),
    }),
  };
}
