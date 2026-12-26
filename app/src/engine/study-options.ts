/*
 * The options of a deck for more ways to answer: type the answer, and read aloud (ADR 0012).
 * They are one value, stored as JSON in `deck.study_options`. A deck with none uses those of the deck above.
 */

export type StudyOptions = {
  /** Show a field to type the answer in. */
  typeAnswer: boolean;
  /** The language of a voice for each side, such as "nb-NO". null: do not read that side. */
  speakFront: string | null;
  speakBack: string | null;
  /** Play the sound of each side, or read it, when it shows. */
  speakAuto: boolean;
};

/** What a deck does with no options stored. Sound plays, as in Anki. */
export const NO_STUDY_OPTIONS: StudyOptions = { typeAnswer: false, speakFront: null, speakBack: null, speakAuto: true };

const language = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{2,35}$/.test(value) ? value : null);

/** The stored options, or null for a deck with none. A backup file can hold anything, so nothing is trusted. */
export function readStudyOptions(stored: string | null | undefined): StudyOptions | null {
  if (!stored) return null;
  try {
    const value = JSON.parse(stored);
    return { typeAnswer: value.typeAnswer === true, speakFront: language(value.speakFront), speakBack: language(value.speakBack), speakAuto: value.speakAuto === true };
  } catch {
    return null;
  }
}

export const sameStudyOptions = (a: StudyOptions, b: StudyOptions) =>
  a.typeAnswer === b.typeAnswer && a.speakFront === b.speakFront && a.speakBack === b.speakBack && a.speakAuto === b.speakAuto;
