import type { Card, ClozeNote } from "../engine";
import { nextReview } from "./format";

// The words of the card editor that the web and the phone both say.

export const FORMATTED_LINE = "Keep the <…> marks to keep the formatting.";

/** One sentence from the same data the table shows. */
export const nextNote = (card: Pick<Card, "state" | "due" | "paused">, now: number) => {
  const next = nextReview(card, now);
  switch (next.kind) {
    case "paused": return "Paused, so it stays out of review.";
    case "new": return "New card, not seen yet.";
    case "today": return "Due today.";
    case "days": return `Next review in ${next.days === 1 ? "1 day" : `${next.days} days`}.`;
  }
};

export type FormField = { key: string; label: string; /** null: banki cannot write this side. */ stored: string | null; /** Its words can be hidden. */ cloze: boolean; /** Its place in the note. */ at?: number };

/** Anki's two fields of a Cloze note, as the form calls them when you make one. */
const CLOZE_LABELS: Record<string, string> = { Text: "Front", "Back Extra": "Note on the answer" };

/** The fields of a fill-the-blank note, or front and back. A new card has two empty ones, and its front can have blanks. */
export function formFields(card: Card | undefined, note: ClozeNote | undefined): FormField[] {
  if (note) {
    return note.fields.map(({ at, name, value, cloze }) => {
      const label = CLOZE_LABELS[name] ?? name;
      // Anki's field names differ by more than case. The place keeps the two apart when a label is a field's name.
      const taken = note.fields.some((other) => other.name !== name && other.name.toLowerCase() === label.toLowerCase());
      return { key: taken ? `${label.toLowerCase()} ${at + 1}` : label.toLowerCase(), label, stored: value, cloze, at };
    });
  }
  const editable = card?.editable ?? { front: "", back: "" };
  return [
    { key: "front", label: "Front", stored: editable.front, cloze: !card },
    { key: "back", label: "Back", stored: editable.back, cloze: false },
  ];
}
