import type { FlatDeck } from "../engine";

/** The deck that S studies when no row has focus: the first with cards due, else the first with new cards. */
export function firstToStudy(flat: FlatDeck[]): FlatDeck | undefined {
  return flat.find((d) => d.due > 0) ?? flat.find((d) => d.new > 0);
}

// The deck of the last review. Decks takes it once, to put focus back on that row.
let studied: number | null = null;

export function noteStudied(deckId: number) {
  studied = deckId;
}

export function takeStudied(): number | null {
  const id = studied;
  studied = null;
  return id;
}
