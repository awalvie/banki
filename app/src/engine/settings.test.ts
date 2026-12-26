import { unzipSync, zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { apkg } from "../test/apkg";
import { memoryStore, openFile, testBackup, testExporter, testImporter } from "../test/memory-store";
import { readApkg } from "./apkg/read-apkg";
import { DEFAULT_DAY_START, dayStart, daysAhead, nextDayStart, setDayStartHour } from "./day";
import { useZone } from "../test/zone";
import { createEngine } from "./engine";
import { SCHEDULE_COLUMNS } from "./review";
import { MIGRATIONS } from "./schema";
import { DEFAULT_SETTINGS } from "./settings";
import type { Clock } from "./engine";

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** A local time (the tests run in Europe/Oslo). */
const oslo = (month: number, d: number, h = 0, min = 0) => new Date(2026, month - 1, d, h, min).getTime();

afterEach(() => setDayStartHour(DEFAULT_DAY_START));

const setup = async (start = oslo(12, 18, 10)) => {
  const store = await memoryStore();
  let t = start;
  const clock: Clock & { set(ms: number): void } = { now: () => t, set: (ms) => (t = ms) };
  const make = () => createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  return { store, clock, make, engine: await make() };
};

describe("the choices for the whole app", () => {
  it("start at 10 new cards, 90%, 4 am and sound that plays", async () => {
    const { engine } = await setup();
    expect(await engine.getSettings()).toEqual({ newPerDay: 10, aim: 90, dayStartsAt: 4, speakAuto: true });
  });

  it("are saved one by one, and are there after a reload", async () => {
    const { engine, make } = await setup();
    await engine.setSettings({ aim: 85 });
    await engine.setSettings({ newPerDay: 0, speakAuto: false });
    setDayStartHour(DEFAULT_DAY_START);
    expect(await (await make()).getSettings()).toEqual({ newPerDay: 0, aim: 85, dayStartsAt: 4, speakAuto: false });
  });

  it("refuse a value that banki does not offer, and save nothing of that call", async () => {
    const { engine } = await setup();
    await expect(engine.setSettings({ newPerDay: 5, aim: 99 as never })).rejects.toThrow();
    await expect(engine.setSettings({ newPerDay: -1 })).rejects.toThrow();
    await expect(engine.setSettings({ newPerDay: 1.5 })).rejects.toThrow();
    await expect(engine.setSettings({ dayStartsAt: 13 })).rejects.toThrow();
    expect(await engine.getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("read a damaged value as the default", async () => {
    const { store, make } = await setup();
    await store.run("INSERT INTO setting (name, value) VALUES ('aim', 3), ('day_starts_at', 'x'), ('new_per_day', 7), ('other', 1)");
    expect(await (await make()).getSettings()).toEqual({ ...DEFAULT_SETTINGS, newPerDay: 7 });
  });

  it("a change counts as a change to back up", async () => {
    const { engine } = await setup();
    let changes = 0;
    engine.onContentChange(() => changes++);
    await engine.setSettings({ aim: 85 });
    expect(changes).toBe(1);
  });
});

describe("new decks start with the choices", () => {
  it("for a deck, a sub-deck and a list; a deck that is here keeps its own", async () => {
    const { engine } = await setup();
    const old = await engine.createDeck("Old");
    await engine.setSettings({ newPerDay: 25, speakAuto: false });
    const top = await engine.createDeck("New");
    const sub = await engine.createDeck("Sub", top.id);
    await engine.addList({ cards: [{ front: "a", back: "b", tags: [] }], deck: { name: "List" } });
    const decks = await engine.listDecks();
    const by = (name: string) => decks.find((d) => d.name === name)!;
    expect(by("Old")).toMatchObject({ id: old.id, newPerDay: 10, study: { speakAuto: true } });
    expect(by("New")).toMatchObject({ newPerDay: 25, study: { speakAuto: false }, studyFrom: top.id });
    // It has no options of its own, so it follows the deck above.
    expect(by("New").children[0]).toMatchObject({ id: sub.id, newPerDay: 25, studyFrom: top.id });
    expect(by("List")).toMatchObject({ newPerDay: 25, study: { speakAuto: false } });
  });

  it("for an imported deck with no number of its own", async () => {
    const { engine } = await setup();
    await engine.setSettings({ newPerDay: 25, speakAuto: false });
    await engine.importApkg(await apkg({ cards: [{}] }));
    expect((await engine.listDecks())[0]).toMatchObject({ newPerDay: 25, study: { speakAuto: false } });
  });
});

/** The `apkg` of the tests, with deck presets as Anki's old files keep them. */
async function withPresets(perDay: unknown, more: { newLimit?: number } = {}) {
  const files = unzipSync(await apkg({ cards: [{}] }));
  const [name] = Object.keys(files).filter((n) => n.startsWith("collection"));
  const file = await openFile(files[name]);
  const [col] = await file.all<{ decks: string }>("SELECT decks FROM col");
  const decks = JSON.parse(col.decks);
  Object.assign(decks[10], { conf: 7, ...more });
  await file.run("ALTER TABLE col ADD COLUMN dconf text");
  await file.run("UPDATE col SET decks = ?, dconf = ?", [JSON.stringify(decks), JSON.stringify({ 7: { id: 7, new: { perDay } } })]);
  const bytes = await file.file();
  await file.close();
  return zipSync({ ...files, [name]: bytes });
}

describe("new cards a day from Anki", () => {
  const read = async (bytes: Uint8Array) => (await readApkg(bytes, { openStore: openFile })).decks[0].newPerDay;

  it("is the preset's number, or the deck's own limit", async () => {
    expect(await read(await withPresets(35))).toBe(35);
    expect(await read(await withPresets(35, { newLimit: 5 }))).toBe(5);
    expect(await read(await withPresets(20, { newLimit: 0 }))).toBe(0);
  });

  it("is none for Anki's own default, a file with no presets and a damaged number", async () => {
    expect(await read(await withPresets(20))).toBeUndefined();
    expect(await read(await apkg({ cards: [{}] }))).toBeUndefined();
    expect(await read(await withPresets("many"))).toBeUndefined();
  });

  it("stays on the imported deck, whatever the start value is", async () => {
    const { engine } = await setup();
    await engine.setSettings({ newPerDay: 3 });
    await engine.importApkg(await withPresets(35));
    expect((await engine.listDecks())[0].newPerDay).toBe(35);
  });
});

describe("the aim", () => {
  const schedules = (store: Awaited<ReturnType<typeof setup>>["store"]) => store.all(`SELECT id, ${SCHEDULE_COLUMNS} FROM card ORDER BY id`);

  /** A deck of four cards, each rated Easy, then due. */
  const studied = async () => {
    const ctx = await setup();
    const deck = await ctx.engine.createDeck("Norsk ord");
    for (const front of ["a", "b", "c", "d"]) await ctx.engine.addCard(deck.id, { front, back: front });
    const run = await ctx.engine.startRun(deck.id);
    while (run.current()) await run.rate("easy");
    ctx.clock.set(ctx.clock.now() + 30 * DAY);
    return { ...ctx, deck };
  };

  it("moves no saved due date when it changes", async () => {
    const { engine, store, deck, make } = await studied();
    const before = await schedules(store);
    const due = (await engine.listDecks())[0].due;
    for (const aim of [80, 85, 95, 90] as const) {
      await engine.setSettings({ aim });
      expect(await schedules(store)).toEqual(before);
    }
    await engine.setSettings({ aim: 95 });
    // Not at a start either, and a run that only looks writes nothing.
    await (await make()).startRun(deck.id);
    expect(await schedules(store)).toEqual(before);
    expect((await engine.listDecks())[0].due).toBe(due);
  });

  it("sets the dates of the ratings from now on: higher means sooner", async () => {
    const { engine, deck } = await studied();
    const run = await engine.startRun(deck.id);
    const good = async (aim: 80 | 90 | 95) => {
      await engine.setSettings({ aim });
      return run.intervals()!.good;
    };
    const [low, mid, high] = [await good(80), await good(90), await good(95)];
    expect(low).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(high);
    // What the label says is what is saved.
    await run.rate("good");
    expect(daysAhead((await engine.getCard(1))!.due!, oslo(12, 18, 10) + 30 * DAY)).toBe(high / DAY);
  });
});

describe("the hour a day starts", () => {
  it("moves the edge of today, round midnight", async () => {
    const { engine } = await setup();
    await engine.setSettings({ dayStartsAt: 0 });
    expect(dayStart(oslo(12, 18, 0, 0))).toBe(oslo(12, 18));
    expect(dayStart(oslo(12, 17, 23, 59))).toBe(oslo(12, 17));
    expect(nextDayStart(oslo(12, 18, 0, 30))).toBe(oslo(12, 19));
    expect(daysAhead(oslo(12, 18, 0, 1), oslo(12, 17, 23, 59))).toBe(1);
    await engine.setSettings({ dayStartsAt: 2 });
    expect(daysAhead(oslo(12, 18, 0, 1), oslo(12, 17, 23, 59))).toBe(0);
    expect(dayStart(oslo(12, 18, 1, 59))).toBe(oslo(12, 17, 2));
    expect(dayStart(oslo(12, 18, 2, 0))).toBe(oslo(12, 18, 2));
  });

  it("works when the clocks change (29 March and 25 October 2026)", async () => {
    const { engine } = await setup();
    for (const hour of [0, 2, 3, 6]) {
      await engine.setSettings({ dayStartsAt: hour });
      for (const [month, day] of [[3, 28], [10, 24]] as const) {
        // Three study days, each one day after the last, over the change.
        const noon = oslo(month, day, 12);
        expect(daysAhead(oslo(month, day + 1, 12), noon)).toBe(1);
        expect(daysAhead(oslo(month, day + 2, 12), noon)).toBe(2);
        for (let t = noon; t < oslo(month, day + 2, 12); t += HOUR / 2) {
          expect(dayStart(t)).toBeLessThanOrEqual(t);
          expect(nextDayStart(t)).toBeGreaterThan(t);
        }
      }
    }
    // 2 am does not exist on 29 March: that day starts when the clock reads 3.
    await engine.setSettings({ dayStartsAt: 2 });
    expect(dayStart(oslo(3, 29, 12))).toBe(oslo(3, 29, 3));
  });

  it("is used by the counts, today's new cards and Progress", async () => {
    // 1 am on the 19th. With the day from 4 am, that is still the 18th.
    const { engine, clock } = await setup(oslo(12, 18, 23));
    await engine.setSettings({ newPerDay: 1 });
    const deck = await engine.createDeck("Norsk ord");
    for (const front of ["a", "b"]) await engine.addCard(deck.id, { front, back: front });
    await (await engine.startRun(deck.id)).rate("easy");
    clock.set(oslo(12, 19, 1));
    expect((await engine.listDecks())[0].new).toBe(0);
    expect((await engine.progress()).done.at(-1)).toMatchObject({ day: oslo(12, 18, 4), cards: 1 });
    await engine.setSettings({ dayStartsAt: 0 });
    expect((await engine.listDecks())[0].new).toBe(1);
    expect((await engine.progress()).done.at(-1)).toMatchObject({ day: oslo(12, 19), cards: 0 });
    expect((await engine.progress()).done.at(-2)).toMatchObject({ cards: 1 });
  });

  it("is loaded by an import that runs on its own, as in the store's worker", async () => {
    const { engine, store, clock } = await setup();
    await engine.setSettings({ dayStartsAt: 6 });
    setDayStartHour(DEFAULT_DAY_START);
    // Review card, due 100 days after the file's first day.
    await testImporter(store, clock)(await apkg({ cards: [{ type: 2, due: 100, ivl: 10 }] }), {});
    const [card] = await store.all<{ due: number }>("SELECT due FROM card");
    expect(new Date(card.due).getHours()).toBe(6);
  });
});

/* Every time is built from the local clock, so these tests hold in any time zone. `offset`: minutes west of UTC in January. */
describe.each([
  { zone: "Europe/Oslo", offset: -60 },
  { zone: "America/New_York", offset: 300 },
  { zone: "Asia/Kolkata", offset: -330 },
])("a new hour and the cards due at the start of a day ($zone)", ({ zone, offset }) => {
  useZone(zone);

  it("runs in that zone", () => expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).toBe(offset));

  // 29 March and 25 October 2026 are nights when Europe changes its clocks; 8 March and 1 November, America.
  const DATES: [month: number, day: number][] = [[3, 8], [3, 29], [10, 25], [11, 1], [12, 18]];
  const startOf = ([month, day]: [number, number], hour: number) => new Date(2026, month - 1, day, hour).getTime();
  /** The study day of a time, as a date. */
  const studyDate = (ms: number) => new Date(dayStart(ms)).toDateString();

  /** One review card at the start of each date, and the given other cards. */
  const withCards = async (hour: number, others: { state: string; due: number }[] = []) => {
    const ctx = await setup();
    await ctx.engine.setSettings({ dayStartsAt: hour });
    const deck = await ctx.engine.createDeck("Norsk ord");
    const cards = [...DATES.map((date) => ({ state: "review", due: startOf(date, hour) })), ...others];
    for (const [i, card] of cards.entries()) {
      const { id } = await ctx.engine.addCard(deck.id, { front: `f${i}`, back: "b" });
      await ctx.store.run("UPDATE card SET state = ?, due = ? WHERE id = ?", [card.state, card.due, id]);
    }
    const dues = async () => (await ctx.store.all<{ due: number }>("SELECT due FROM card ORDER BY id")).map((r) => r.due);
    return { ...ctx, deck, dues };
  };

  it.each([
    [4, 6],
    [4, 0],
    [4, 2],
    [4, 3],
    [2, 3],
    [6, 1],
  ])("moves from %i to %i, keeps the study day, and goes back to the same time", async (from, to) => {
    const { engine, dues } = await withCards(from);
    const before = await dues();
    const days = before.map(studyDate);
    await engine.setSettings({ dayStartsAt: to });
    expect(await dues()).toEqual(DATES.map((date) => startOf(date, to)));
    expect((await dues()).map(studyDate)).toEqual(days);
    await engine.setSettings({ dayStartsAt: from });
    expect(await dues()).toEqual(before);
  });

  it("goes through an hour that does not exist that night, and back", async () => {
    const { engine, dues } = await withCards(4);
    const before = await dues();
    for (const hour of [2, 5, 2, 0, 3, 2, 4]) await engine.setSettings({ dayStartsAt: hour });
    expect(await dues()).toEqual(before);
  });

  it("moves relearning and day learning cards too, and leaves every other time", async () => {
    const at = (hour: number, ms = 0) => new Date(2026, 11, 18, hour).getTime() + ms;
    const { engine, dues } = await withCards(4, [
      { state: "relearning", due: at(4) },
      { state: "learning", due: at(4) },
      { state: "review", due: at(4, 1) },
      { state: "review", due: at(4, 60_000) },
      { state: "review", due: at(5) },
      { state: "new", due: at(4) },
    ]);
    await engine.setSettings({ dayStartsAt: 6 });
    expect((await dues()).slice(DATES.length)).toEqual([at(6), at(6), at(4, 1), at(4, 60_000), at(5), at(4)]);
  });

  it("keeps an imported card on its day", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(await apkg({ cards: [{ type: 2, due: 100, ivl: 10 }, { type: 2, due: 109, ivl: 10 }] }));
    const read = async () => (await store.all<{ due: number }>("SELECT due FROM card ORDER BY id")).map((r) => [new Date(r.due).toDateString(), new Date(r.due).getHours()]);
    const before = await read();
    await engine.setSettings({ dayStartsAt: 6 });
    expect(await read()).toEqual(before.map(([day]) => [day, 6]));
  });

  it("saves neither the hour nor the times when the write fails", async () => {
    const { engine, store, dues } = await withCards(4);
    const before = await dues();
    await store.run("CREATE TRIGGER no_move BEFORE UPDATE OF due ON card BEGIN SELECT RAISE(ABORT, 'no'); END");
    await expect(engine.setSettings({ dayStartsAt: 6 })).rejects.toThrow();
    expect(await dues()).toEqual(before);
    expect((await engine.getSettings()).dayStartsAt).toBe(4);
    expect(await store.all("SELECT value FROM setting WHERE name = 'day_starts_at'")).toEqual([{ value: 4 }]);
  });
});

describe("the choices in a backup", () => {
  it("come back with a restore", async () => {
    const { engine } = await setup();
    await engine.setSettings({ aim: 95, dayStartsAt: 2, newPerDay: 30, speakAuto: false });
    const file = await engine.backup();
    const other = await setup();
    await other.engine.setSettings({ aim: 80 });
    await other.engine.restore(file);
    expect(await other.engine.getSettings()).toEqual({ aim: 95, dayStartsAt: 2, newPerDay: 30, speakAuto: false });
    expect(dayStart(oslo(12, 18, 3))).toBe(oslo(12, 18, 2));
  });

  it("are the defaults after a restore of a backup from before them", async () => {
    // A backup as the schema before the `setting` table made it.
    const old = await openFile();
    const before = MIGRATIONS.findIndex((step) => typeof step === "string" && step.includes("CREATE TABLE setting"));
    for (const step of MIGRATIONS.slice(0, before)) {
      if (typeof step === "string") await old.run(step);
      else await step(old);
    }
    await old.run(`PRAGMA user_version = ${before}`);
    await old.run(`PRAGMA application_id = ${0x62616e6b}`);
    const file = await old.file();
    await old.close();

    const { engine } = await setup();
    await engine.setSettings({ aim: 95, dayStartsAt: 2 });
    await engine.restore(file);
    expect(await engine.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(dayStart(oslo(12, 18, 3))).toBe(oslo(12, 17, 4));
  });
});
