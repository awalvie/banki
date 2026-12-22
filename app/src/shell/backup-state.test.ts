import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => stored.set(k, v),
  removeItem: (k: string) => stored.delete(k),
});
const fresh = async () => {
  vi.resetModules();
  return import("./backup-state");
};

describe("the backup hint and ratings", () => {
  beforeEach(() => stored.clear());

  it("comes back after many ratings since the backup", async () => {
    const { noteBackup, noteRatings, RATINGS_PER_HINT } = await fresh();
    noteBackup(1000);
    const times: number[] = [];
    await noteRatings(async (t) => (times.push(t), RATINGS_PER_HINT - 1));
    expect(stored.get("banki.backup")).toBe("saved");
    await noteRatings(async (t) => (times.push(t), RATINGS_PER_HINT));
    expect(stored.get("banki.backup")).toBe("changed");
    expect(times).toEqual([1000, 1000]);
  });

  it("counts from a restore, not from the backup before it", async () => {
    const { noteBackup, noteRestored, noteRatings } = await fresh();
    noteBackup(1000);
    noteRestored();
    let from = 0;
    await noteRatings(async (t) => ((from = t), 0));
    expect(from).toBeGreaterThan(1000);
  });

  it("keeps a backup that was saved while it counted", async () => {
    const { noteBackup, noteRatings, RATINGS_PER_HINT } = await fresh();
    noteBackup(1000);
    await noteRatings(async () => (noteBackup(2000), RATINGS_PER_HINT));
    expect(stored.get("banki.backup")).toBe("saved");
  });

  it("starts at the last backup in a browser from before the count", async () => {
    stored.set("banki.backup", "saved").set("banki.backup.at", "500");
    const { noteRatings } = await fresh();
    let from = 0;
    await noteRatings(async (t) => ((from = t), 0));
    expect(from).toBe(500);
  });
});
