import { clozeSpans } from "../engine";

// The words of the card editor about fill-the-blank cards.

export const cardCount = (n: number) => (n === 1 ? "1 card" : `${n} cards`);

/** How many cards come out of the blanks. Two blanks with one number are one card. */
export function blankCards(cards: number, texts: string[]): string {
  const blanks = texts.reduce((sum, text) => sum + clozeSpans(text).spans.length, 0);
  return blanks === cards ? `${cardCount(cards)}, one for each blank.` : `${cardCount(cards)} from ${blanks === 1 ? "1 blank" : `${blanks} blanks`}.`;
}

export const goingLine = (numbers: number[]) =>
  numbers.length === 1 ? `The card for blank ${numbers[0]} goes when you save.` : `The cards for blanks ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)} go when you save.`;

export const removedLine = (n: number) => (n === 1 ? "Blank removed, with its card." : `${n} blanks removed, with their cards.`);
