import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { useZone } from "../test/zone";
import { readApkg } from "./apkg/read-apkg";
import { dayStart, daysAhead } from "./day";
import { createEngine } from "./engine";
import { makeImporter } from "./import/import-apkg";

/** Exports one review card due at `due`, then says which study day the file gives it. */
async function exportedDay(now: number, due: number, lastReview: number) {
  const store = await memoryStore();
  const clock = { now: () => now };
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Norsk ord");
  const card = await engine.addCard(deck.id, { front: "huske", back: "to remember" });
  await store.run("UPDATE card SET state = 'review', due = ?, stability = 10, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", [due, lastReview, card.id]);
  const [out] = (await readApkg(await engine.exportApkg(deck.id), { openStore: openFile })).cards;
  if (out.state === "new") throw new Error("The card came out as new.");
  return { day: out.dueAt, interval: out.interval };
}

/** A local time: month 1 is January. */
const at = (year: number, month: number, day: number, hour: number, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();

// The days each zone moves its clock in 2027: forward, then back.
const zones = [
  { zone: "Europe/Oslo", forward: [3, 28], back: [10, 31] },
  { zone: "America/New_York", forward: [3, 14], back: [11, 7] },
] as const;

describe.each(zones)("export: review days in $zone", ({ zone, forward, back }) => {
  useZone(zone);

  // The due dates are in winter and summer time, and on the days the clock moves. So is the day of the export.
  const dates = [[1, 15], [7, 15], forward, back, [forward[0], forward[1] + 1], [back[0], back[1] === 31 ? 30 : back[1] - 1]];
  const exportDays = [[1, 10], [7, 10]];
  const cases = dates.flatMap(([month, day]) => exportDays.map(([nowMonth, nowDay]) => ({ month, day, nowMonth, nowDay })));

  it.each(cases)("due on $month/$day, exported on $nowMonth/$nowDay", async ({ month, day, nowMonth, nowDay }) => {
    const now = at(2027, nowMonth, nowDay, 12);
    for (const [hour, minute] of [[3, 0], [3, 30], [3, 59], [4, 0], [4, 30], [23, 0]]) {
      const due = at(2027, month, day, hour, minute);
      const last = at(2027, month, day - 10, hour, minute);
      const out = await exportedDay(now, due, last);
      expect([hour, minute, new Date(out.day).toDateString()]).toEqual([hour, minute, new Date(dayStart(due)).toDateString()]);
      expect(out.interval).toBe(daysAhead(due, last));
    }
  });
});
