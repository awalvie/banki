import type { Comparison, Letters } from "../engine";

// The words of a typed answer that the web and the phone app share.

const wrongParts = (letters: Letters) => letters.filter((run) => !run.ok).map((run) => (run.text === " " ? "a space" : run.text)).join(", ");

/** What a screen reader hears when the answer shows. */
export function comparisonWords(result: Comparison, typed: string, answer: string): string {
  if (result.right) return `Right: ${answer}.`;
  const wrong = wrongParts(result.typed);
  const missed = wrongParts(result.expected);
  return [`Not the same. You typed ${typed.trim()}.`, `The answer is ${answer}.`, wrong && `Wrong: ${wrong}.`, missed && `Missed: ${missed}.`].filter(Boolean).join(" ");
}
