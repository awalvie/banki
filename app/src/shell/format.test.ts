import { describe, expect, it } from "vitest";
import { formatCount, nextReview } from "./format";

const now = Date.UTC(2026, 11, 18, 9);
const DAY = 86_400_000;

describe("nextReview", () => {
  it("says new for a new card", () => {
    expect(nextReview({ state: "new", due: null }, now)).toBe("new");
  });

  it("says today for a card due now or late", () => {
    expect(nextReview({ state: "review", due: now - DAY }, now)).toBe("today");
    expect(nextReview({ state: "review", due: now }, now)).toBe("today");
  });

  it("counts days ahead", () => {
    expect(nextReview({ state: "review", due: now + DAY }, now)).toBe("in 1 day");
    expect(nextReview({ state: "review", due: now + 3 * DAY }, now)).toBe("in 3 days");
  });
});

describe("formatCount", () => {
  it("groups thousands", () => {
    expect(formatCount(1240)).toBe("1,240");
  });
});
