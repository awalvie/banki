import { describe, expect, it } from "vitest";
import { recallPercent, studyTimeLine, timeText } from "./progress-words";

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
