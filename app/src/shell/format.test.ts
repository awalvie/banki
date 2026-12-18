import { describe, expect, it } from "vitest";
import { formatCount, nextReview, nextReviewText } from "./format";

const now = Date.UTC(2026, 11, 18, 9);
const DAY = 86_400_000;

describe("nextReview", () => {
  it("says new for a new card", () => {
    expect(nextReview({ state: "new", due: null }, now)).toEqual({ kind: "new" });
  });

  it("says today for a card due now or late", () => {
    expect(nextReview({ state: "review", due: now - DAY }, now)).toEqual({ kind: "today" });
    expect(nextReview({ state: "review", due: now }, now)).toEqual({ kind: "today" });
  });

  it("counts days ahead", () => {
    expect(nextReview({ state: "review", due: now + DAY }, now)).toEqual({ kind: "days", days: 1 });
    expect(nextReview({ state: "review", due: now + 3 * DAY }, now)).toEqual({ kind: "days", days: 3 });
  });
});

describe("nextReviewText", () => {
  it("writes each kind", () => {
    expect(nextReviewText({ kind: "new" })).toBe("new");
    expect(nextReviewText({ kind: "today" })).toBe("today");
    expect(nextReviewText({ kind: "days", days: 1 })).toBe("in 1 day");
    expect(nextReviewText({ kind: "days", days: 3 })).toBe("in 3 days");
  });
});

describe("formatCount", () => {
  it("groups thousands", () => {
    expect(formatCount(1240)).toBe("1,240");
  });
});
