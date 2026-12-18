import { describe, expect, it } from "vitest";
import { backupFileName, cardCount, backupTimeText, deckLabel, pathLabel, doneLine, formatCount, formatInterval, nextReview, nextReviewText, undoneText } from "./format";

const now = new Date(2026, 11, 18, 9).getTime();
const DAY = 86_400_000;
/** A card as the table shows it, not paused. */
const card = (state: "new" | "review", due: number | null) => ({ state, due, paused: false });

describe("nextReview", () => {
  it("says paused for a paused card, whatever its date", () => {
    expect(nextReview({ state: "review", due: now - DAY, paused: true }, now)).toEqual({ kind: "paused" });
  });

  it("says new for a new card", () => {
    expect(nextReview(card("new", null), now)).toEqual({ kind: "new" });
  });

  it("says today for a card due now or late", () => {
    expect(nextReview(card("review", now - DAY), now)).toEqual({ kind: "today" });
    expect(nextReview(card("review", now), now)).toEqual({ kind: "today" });
  });

  it("counts days ahead", () => {
    expect(nextReview(card("review", now + DAY), now)).toEqual({ kind: "days", days: 1 });
    expect(nextReview(card("review", now + 3 * DAY), now)).toEqual({ kind: "days", days: 3 });
  });
});

describe("nextReview at the day edge", () => {
  it("keeps the night before 4 am in the same day", () => {
    const late = new Date(2026, 11, 19, 1).getTime();
    expect(nextReview(card("review", new Date(2026, 11, 19, 3).getTime()), late)).toEqual({ kind: "today" });
    expect(nextReview(card("review", new Date(2026, 11, 19, 5).getTime()), late)).toEqual({ kind: "days", days: 1 });
    expect(nextReview(card("review", new Date(2026, 11, 20, 5).getTime()), late)).toEqual({ kind: "days", days: 2 });
  });
});

describe("formatInterval", () => {
  it("writes minutes, hours, days, months and years", () => {
    expect(formatInterval(10_000)).toBe("1m");
    expect(formatInterval(5.5 * 60_000)).toBe("6m");
    expect(formatInterval(10 * 60_000)).toBe("10m");
    expect(formatInterval(3 * 3_600_000)).toBe("3h");
    expect(formatInterval(8 * DAY)).toBe("8d");
    expect(formatInterval(45 * DAY)).toBe("2mo");
    expect(formatInterval(400 * DAY)).toBe("1.1y");
    expect(formatInterval(730 * DAY)).toBe("2y");
  });
});

describe("nextReviewText", () => {
  it("writes each kind", () => {
    expect(nextReviewText({ kind: "paused" })).toBe("paused");
    expect(nextReviewText({ kind: "new" })).toBe("new");
    expect(nextReviewText({ kind: "today" })).toBe("today");
    expect(nextReviewText({ kind: "days", days: 1 })).toBe("in 1 day");
    expect(nextReviewText({ kind: "days", days: 3 })).toBe("in 3 days");
  });
});

describe("pathLabel", () => {
  it("shows the way down with arrows", () => expect(pathLabel("Norsk::Verb")).toBe("Norsk › Verb"));
  it("leaves a plain name alone", () => expect(pathLabel("Norsk")).toBe("Norsk"));
});

describe("deckLabel", () => {
  const decks = [
    { name: "Norsk", path: "Norsk" },
    { name: "Verb", path: "Norsk::Verb" },
    { name: "Verb", path: "Svensk::Verb" },
  ];
  it("is the own name when it is the only one", () => expect(deckLabel(decks, decks[0])).toBe("Norsk"));
  it("shows the way down when two decks share a name", () => expect(deckLabel(decks, decks[1])).toBe("Norsk › Verb"));
});

describe("formatCount", () => {
  it("groups thousands", () => {
    expect(formatCount(1240)).toBe("1,240");
  });
});

describe("doneLine", () => {
  it("counts cards and whole minutes", () => {
    expect(doneLine(47, 14 * 60_000)).toBe("47 cards in 14 minutes.");
    expect(doneLine(1, 20_000)).toBe("1 card in 1 minute.");
    expect(doneLine(3, 89_000)).toBe("3 cards in 1 minute.");
  });
});

describe("undoneText", () => {
  it("names the rating and the card", () => {
    expect(undoneText("good", "huske")).toBe("Undid Good on huske");
  });
});

describe("backupFileName", () => {
  it("uses the local date", () => {
    expect(backupFileName(new Date(2026, 11, 8, 23, 30).getTime())).toBe("banki-backup-2026-12-08.banki");
  });
});

describe("backupTimeText", () => {
  it("gives the local day, month and time", () => {
    expect(backupTimeText(new Date(2026, 11, 18, 14, 2).getTime())).toBe("18 Dec, 14:02");
  });
});

describe("cardCount", () => {
  it("says card for one and cards for the rest, with commas", () => {
    expect([0, 1, 2, 1240].map(cardCount)).toEqual(["0 cards", "1 card", "2 cards", "1,240 cards"]);
  });
});
