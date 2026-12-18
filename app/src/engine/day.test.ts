import { describe, expect, it } from "vitest";
import { daysAhead, dayStart, nextDayStart } from "./day";

const oslo = (y: number, month: number, d: number, h = 0, min = 0) => new Date(y, month - 1, d, h, min).getTime();
const HOUR = 3_600_000;

describe("the study day (Europe/Oslo)", () => {
  it("runs the zone the tests expect", () => {
    expect(new Date(Date.UTC(2026, 0, 1, 12)).getHours()).toBe(13);
  });

  it("starts at 4 am", () => {
    expect(dayStart(oslo(2026, 12, 18, 10))).toBe(oslo(2026, 12, 18, 4));
    expect(dayStart(oslo(2026, 12, 18, 4))).toBe(oslo(2026, 12, 18, 4));
    expect(dayStart(oslo(2026, 12, 18, 3, 59))).toBe(oslo(2026, 12, 17, 4));
    expect(nextDayStart(oslo(2026, 12, 18, 10))).toBe(oslo(2026, 12, 19, 4));
  });

  it("counts study days ahead", () => {
    const now = oslo(2026, 12, 18, 23);
    expect(daysAhead(oslo(2026, 12, 19, 3), now)).toBe(0);
    expect(daysAhead(oslo(2026, 12, 19, 4), now)).toBe(1);
    expect(daysAhead(oslo(2026, 12, 17, 12), now)).toBe(-1);
  });

  it("handles the day the clocks go forward (29 March 2026)", () => {
    // The study day of 28 March ends at 04:00 on the 29th: 23 hours, because the clock jumps at 02:00.
    expect(nextDayStart(oslo(2026, 3, 28, 12)) - dayStart(oslo(2026, 3, 28, 12))).toBe(23 * HOUR);
    expect(nextDayStart(oslo(2026, 3, 29, 12)) - dayStart(oslo(2026, 3, 29, 12))).toBe(24 * HOUR);
    expect(dayStart(oslo(2026, 3, 29, 5))).toBe(oslo(2026, 3, 29, 4));
    expect(dayStart(oslo(2026, 3, 29, 1))).toBe(oslo(2026, 3, 28, 4));
    expect(daysAhead(oslo(2026, 3, 30, 10), oslo(2026, 3, 28, 10))).toBe(2);
    expect(daysAhead(oslo(2026, 3, 29, 10), oslo(2026, 3, 28, 23))).toBe(1);
  });

  it("handles the day the clocks go back (25 October 2026)", () => {
    expect(oslo(2026, 10, 25, 4) - oslo(2026, 10, 24, 4)).toBe(25 * HOUR);
    // 02:30 happens twice on 25 October. Both belong to the day that began on the 24th.
    const first = Date.UTC(2026, 9, 25, 0, 30);
    const second = Date.UTC(2026, 9, 25, 1, 30);
    expect(dayStart(first)).toBe(oslo(2026, 10, 24, 4));
    expect(dayStart(second)).toBe(oslo(2026, 10, 24, 4));
    expect(nextDayStart(first)).toBe(oslo(2026, 10, 25, 4));
    expect(daysAhead(oslo(2026, 10, 26, 10), oslo(2026, 10, 24, 10))).toBe(2);
    expect(daysAhead(oslo(2026, 10, 25, 10), oslo(2026, 10, 24, 23))).toBe(1);
  });
});
