import { afterEach, beforeEach } from "vitest";

/** Runs the tests of this block with the clock of `zone`. The suite's own zone comes back after each test (see tz.ts). */
export function useZone(zone: string) {
  let before: string | undefined;
  beforeEach(() => {
    before = process.env.TZ;
    process.env.TZ = zone;
  });
  afterEach(() => {
    process.env.TZ = before;
  });
}
