import type { ReadReview } from "../apkg/types";

/*
 * Which log rows count as answers, and where a card's history starts. This follows Anki's own rule
 * (ankitects/anki at fd8bcb46cefe, see docs/research-apkg.md):
 * - `rslib/src/revlog/mod.rs` L101-129: a reset is a Manual row with ease factor 0. A cram row is a
 *   Filtered row with ease factor 0. A row counts as an answer when a button was chosen and it is not cram.
 *   Manual set-due rows and Rescheduled rows have no button, so they are never answers.
 * - `rslib/src/scheduler/fsrs/params.rs` L401-: reading back from the newest row, the history stops at the
 *   last reset; and it starts at the first row of the last run of Learning rows.
 * Difference: when the log has no Learning row (a cut-off log), Anki infers a starting state from the first
 * row's interval and ease. banki starts from the first answer and does not guess.
 */
const isReset = (r: ReadReview) => r.kind === "manual" && r.factor === 0;
const isCram = (r: ReadReview) => r.kind === "filtered" && r.factor === 0;

/** The answers that make a card's memory: after its last reset, from its last learning run, oldest first. */
export function answersOf(log: ReadReview[]): ReadReview[] {
  const rows = [...log].sort((a, b) => a.id - b.id);
  const reset = rows.map(isReset).lastIndexOf(true);
  const answers = rows.slice(reset + 1).filter((r) => r.rating > 0 && !isCram(r));
  const lastLearn = answers.map((r) => r.kind === "learning").lastIndexOf(true);
  if (lastLearn < 0) return answers;
  let first = lastLearn;
  while (first > 0 && answers[first - 1].kind === "learning") first--;
  return answers.slice(first);
}
