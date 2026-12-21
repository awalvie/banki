import { describe, expect, it } from "vitest";
import type { FlatDeck } from "../engine";
import { firstToStudy, noteStudied, takeStudied } from "./deck-focus";

const deck = (id: number, due: number, fresh: number) => ({ id, due, new: fresh }) as FlatDeck;

describe("firstToStudy", () => {
  it("is the first deck with cards due, also after a deck with only new cards", () => {
    expect(firstToStudy([deck(1, 0, 5), deck(2, 3, 0), deck(3, 9, 0)])?.id).toBe(2);
  });
  it("is the first deck with new cards when nothing is due", () => {
    expect(firstToStudy([deck(1, 0, 0), deck(2, 0, 5)])?.id).toBe(2);
  });
  it("is none when there is nothing to study", () => {
    expect(firstToStudy([deck(1, 0, 0)])).toBeUndefined();
  });
});

describe("the studied deck", () => {
  it("is given once", () => {
    noteStudied(7);
    expect(takeStudied()).toBe(7);
    expect(takeStudied()).toBeNull();
  });
});
