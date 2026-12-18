import { describe, expect, it } from "vitest";
import { focusedDeckId } from "./focused-deck";

describe("focusedDeckId", () => {
  it("asks Decks for the focused deck", () => {
    expect(focusedDeckId({ current: () => 3 })).toBe(3);
    expect(focusedDeckId({ current: () => null })).toBeNull();
  });

  it("is null once Decks has gone", () => {
    expect(focusedDeckId({ current: null })).toBeNull();
  });
});
