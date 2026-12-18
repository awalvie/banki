import { describe, expect, it } from "vitest";
import { hidesNav, parseRoute } from "./route";

describe("parseRoute", () => {
  it("opens Decks when the hash is empty or unknown", () => {
    expect(parseRoute("")).toEqual({ name: "decks" });
    expect(parseRoute("#/nope")).toEqual({ name: "decks" });
  });

  it("reads the screens", () => {
    expect(parseRoute("#/import")).toEqual({ name: "import" });
    expect(parseRoute("#/deck/3")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/review/12")).toEqual({ name: "review", id: 12 });
    expect(parseRoute("#/done")).toEqual({ name: "done" });
  });

  it("falls back to Decks when the deck id is missing or not a number", () => {
    expect(parseRoute("#/deck")).toEqual({ name: "decks" });
    expect(parseRoute("#/deck/abc")).toEqual({ name: "decks" });
  });

  it("reads the card editor on a deck", () => {
    expect(parseRoute("#/deck/3/add")).toEqual({ name: "deck", id: 3, card: "new" });
    expect(parseRoute("#/deck/3/card/7")).toEqual({ name: "deck", id: 3, card: 7 });
  });

  it("shows the deck alone when the card is missing or not a number", () => {
    expect(parseRoute("#/deck/3/card")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/deck/3/card/x")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/deck/3/other")).toEqual({ name: "deck", id: 3 });
  });

  it("hides the nav on Review and Done only", () => {
    expect(hidesNav(parseRoute("#/review/1"))).toBe(true);
    expect(hidesNav(parseRoute("#/done"))).toBe(true);
    expect(hidesNav(parseRoute("#/decks"))).toBe(false);
  });
});
