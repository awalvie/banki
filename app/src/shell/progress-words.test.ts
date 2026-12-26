import { describe, expect, it } from "vitest";
import { comingBars, doneBars, recallPercent, stageRows, startedLine, studyTimeLine, timeText, todayNumbers } from "./progress-words";

describe("recallPercent", () => {
  it("says nothing with fewer than 20 reviews", () => {
    expect(recallPercent({ reviews: 19, passed: 19 })).toBeNull();
    expect(recallPercent({ reviews: 20, passed: 17 })).toBe(85);
  });

  it("does not round to all or none", () => {
    expect(recallPercent({ reviews: 1000, passed: 999 })).toBe(99);
    expect(recallPercent({ reviews: 1000, passed: 1 })).toBe(1);
    expect(recallPercent({ reviews: 30, passed: 30 })).toBe(100);
  });
});

describe("timeText", () => {
  it("says minutes and hours", () => {
    expect([0, 20_000, 6 * 60_000, 60 * 60_000, 80 * 60_000].map(timeText)).toEqual(["0 min", "under 1 min", "6 min", "1 h", "1 h 20 min"]);
  });
});

describe("studyTimeLine", () => {
  it("starts with a capital", () => {
    expect([20_000, 6 * 60_000].map(studyTimeLine)).toEqual(["Under 1 min of study in the last 30 days.", "6 min of study in the last 30 days."]);
  });
});

// 1 December 2026 is a Tuesday.
const days = (cards: Record<number, number>) => Array.from({ length: 30 }, (_, i) => ({ day: Date.UTC(2026, 11, 1 + i, 9), cards: cards[i] ?? 0, ms: (cards[i] ?? 0) * 12_000 }));

describe("the days of a chart", () => {
  it("shows a week when there is little, with today picked", () => {
    const { bars, start } = doneBars(days({ 29: 30 }));
    expect([bars.length, start, bars[6]]).toEqual([7, 6, { value: 30, name: "Today", text: "30 cards · 6 min", short: "Today", top: "30" }]);
    expect(bars[5]).toMatchObject({ text: "0 cards", top: "" });
  });

  it("goes back to the first day with an answer, up to 30 days", () => {
    expect(doneBars(days({ 15: 1, 29: 2 })).bars).toHaveLength(15);
    expect(doneBars(days({ 0: 1 })).bars).toHaveLength(30);
  });

  it("looks ahead to the last day with cards, and picks the first", () => {
    const { bars, start } = comingBars(days({ 1: 3, 8: 14 }));
    expect([bars.length, start, bars[1]]).toEqual([9, 1, { value: 3, name: "Wed 2 Dec", text: "3 cards", short: "Wed", top: "3" }]);
    expect(comingBars(days({ 29: 1 })).bars).toHaveLength(30);
  });
});

describe("where the cards are", () => {
  const stages = { new: 10_190, learning: 0, short: 30, long: 0, paused: 0 };
  it("compares only the cards you started", () => {
    expect(startedLine(stages)).toBe("30 cards started · 10,190 new");
    expect(stageRows(stages)).toEqual([{ key: "learning", cards: 0, share: 0 }, { key: "short", cards: 30, share: 1 }, { key: "long", cards: 0, share: 0 }]);
    expect(stageRows({ ...stages, short: 0 })).toEqual([]);
    expect(stageRows({ ...stages, paused: 15 }).at(-1)).toEqual({ key: "paused", cards: 15, share: 0.5 });
  });
});

describe("today", () => {
  it("has cards, time and what is still due", () => {
    expect(todayNumbers({ done: days({ 29: 1 }), coming: days({ 0: 4 }) })).toEqual([{ value: "1", label: "card done" }, { value: "< 1 min", label: "of study" }, { value: "4", label: "still due" }]);
  });
});
