import { describe, expect, it } from "vitest";
import { apkg, CRT, type TestPackage } from "../test/apkg";
import { testApp } from "../test/app";
import { useZone } from "../test/zone";

const MIN = 60_000;
const DAY = 86_400_000;
/** A local time in the zone of the test. */
const local = (y: number, month: number, d: number, h = 12, min = 0) => new Date(y, month - 1, d, h, min).getTime();
/** The number of the day in a package made on 1 September 2026: Anki's `due` of a review card. */
const ankiDay = (month: number, d: number) => (Date.UTC(2026, month - 1, d) - Date.UTC(2026, 8, 1)) / DAY;

const imported = async (start: number, pkg: TestPackage) => {
  const app = await testApp(start);
  await app.engine.importApkg(await apkg(pkg));
  const [deck] = await app.engine.listDecks();
  const due = async (at: number) => {
    app.clock.set(at);
    return (await app.engine.listDecks())[0].due;
  };
  return { ...app, deck, due };
};

describe("the due day of an imported card", () => {
  const dec15 = ankiDay(12, 15);
  it.each([
    ["a file made in summer time", { cards: [{ type: 2, due: dec15 }] }],
    ["a file from another UTC offset", { creationOffset: -330, cards: [{ type: 2, due: dec15 }] }],
    ["a file with rollover at midnight", { creationOffset: -60, rollover: 0, crt: Date.UTC(2026, 8, 1, 12) / 1000, cards: [{ type: 2, due: dec15 }] }],
    ["a learning step of days", { cards: [{ type: 1, due: dec15 }] }],
  ])("%s: due on Anki's day, not before", async (_, pkg) => {
    const { due } = await imported(local(2026, 12, 1), pkg);
    expect(await due(local(2026, 12, 14))).toBe(0);
    // Not 03:59: a learning card shows up to 20 minutes before it is due.
    expect(await due(local(2026, 12, 15, 3, 30))).toBe(0);
    expect(await due(local(2026, 12, 15, 4))).toBe(1);
  });

  describe("in a zone west of the file", () => {
    useZone("America/Los_Angeles");
    it("is the same calendar day", async () => {
      const { due } = await imported(local(2026, 12, 1), { cards: [{ type: 2, due: dec15 }] });
      expect(await due(local(2026, 12, 14))).toBe(0);
      expect(await due(local(2026, 12, 15, 4))).toBe(1);
    });
  });
});

/** Rates a new card Easy at `first`, then reads the next intervals at `second`. */
const intervalsAfter = async (first: number, second: number) => {
  const { engine, clock } = await testApp(first);
  const deck = await engine.createDeck("x");
  await engine.addCard(deck.id, { front: "a", back: "b" });
  await (await engine.startRun(deck.id)).rate("easy");
  clock.set(second);
  const run = await engine.startRun(deck.id);
  expect(run.current()).not.toBeNull();
  return run.intervals()!;
};

/** The next intervals of an imported card with two answers in its log and no FSRS data, so banki replays them. */
const replayed = async (first: number, second: number, now: number) => {
  const card = { type: 2, due: 0 };
  const { engine, deck } = await imported(now, {
    cards: [card],
    reviews: [{ id: first, card: 5000, ease: 3, type: 0 }, { id: second, card: 5000, ease: 3 }],
  });
  return (await engine.startRun(deck.id)).intervals()!;
};

describe.each(["America/Los_Angeles", "Europe/Oslo", "Asia/Kolkata", "Pacific/Auckland"])("study days in %s", (zone) => {
  useZone(zone);

  it("runs in that zone", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata")).toBe(zone);
  });

  // Every pair of hours is twelve study days apart, so banki must give the same answer for each.
  const pairs = [[5, 5], [23, 5], [5, 23], [12, 12], [14, 16], [1, 1]] as const;
  const at = ([a, b]: readonly [number, number]) =>
    // An hour before 4 am belongs to the study day of the date before.
    [local(2026, 12, a < 4 ? 2 : 1, a), local(2026, 12, b < 4 ? 14 : 13, b)] as const;

  it("counts days between reviews from 4 am, not from UTC midnight", async () => {
    const all = [];
    for (const pair of pairs) all.push(await intervalsAfter(...at(pair)));
    for (const got of all) expect(got).toEqual(all[0]);
    // One study day more gives another answer, so the check above can tell.
    expect(await intervalsAfter(local(2026, 12, 1, 12), local(2026, 12, 14, 12))).not.toEqual(all[0]);
  });

  it("counts the days of an imported review log the same way", async () => {
    const all = [];
    for (const pair of pairs) all.push(await replayed(...at(pair), local(2026, 12, 20)));
    for (const got of all) expect(got).toEqual(all[0]);
  });

  it("gives the same memory for two answers on one study day, whatever the hour", async () => {
    const answers = async (h: number) => {
      const { engine, clock, store } = await testApp(local(2026, 12, 1, h, 50));
      const deck = await engine.createDeck("x");
      await engine.addCard(deck.id, { front: "a", back: "b" });
      const run = await engine.startRun(deck.id);
      await run.rate("good");
      clock.pass(20 * MIN);
      await run.rate("good");
      return (await store.all<{ stability: number }>("SELECT stability FROM card"))[0].stability;
    };
    const all = [];
    for (let h = 4; h < 24; h++) all.push(await answers(h));
    expect(new Set(all).size).toBe(1);
  });

  it("keeps a learning step exact to the minute", async () => {
    const { engine, clock, store } = await testApp(local(2026, 12, 1, 15, 55));
    const deck = await engine.createDeck("x");
    await engine.addCard(deck.id, { front: "a", back: "b" });
    const run = await engine.startRun(deck.id);
    expect(run.intervals()!.good).toBe(10 * MIN);
    await run.rate("good");
    expect(await store.all("SELECT due, last_review FROM card")).toEqual([{ due: clock.now() + 10 * MIN, last_review: clock.now() }]);
  });
});

describe("a clock change", () => {
  /** Rates Easy at `now` and checks that the card is due exactly the days the button said. */
  const saysAndDoes = async (now: number) => {
    const { engine, clock } = await testApp(now);
    const deck = await engine.createDeck("x");
    await engine.addCard(deck.id, { front: "a", back: "b" });
    const run = await engine.startRun(deck.id);
    const label = run.intervals()!.easy;
    expect(label % DAY).toBe(0);
    await run.rate("easy");
    const d = new Date(now);
    // The study day of `now`, then as many days as the label.
    const day = d.getDate() - (d.getHours() < 4 ? 1 : 0) + label / DAY;
    const due = async (at: number) => {
      clock.set(at);
      return (await engine.listDecks())[0].due;
    };
    expect(await due(new Date(d.getFullYear(), d.getMonth(), day, 3, 59).getTime())).toBe(0);
    expect(await due(new Date(d.getFullYear(), d.getMonth(), day, 4).getTime())).toBe(1);
  };

  type When = [year: number, month: number, day: number, hour: number, minute: number];
  describe.each<[string, When, When]>([
    ["Europe/Oslo", [2026, 10, 20, 4, 10], [2026, 3, 25, 3, 50]],
    ["America/Los_Angeles", [2026, 10, 28, 4, 10], [2026, 3, 4, 3, 50]],
    ["Pacific/Auckland", [2026, 4, 1, 4, 10], [2026, 9, 23, 3, 50]],
  ])("in %s", (zone, back, forward) => {
    useZone(zone);
    it("back: the card is due on the day the button says", async () => saysAndDoes(local(...back)));
    it("forward: the card is due on the day the button says", async () => saysAndDoes(local(...forward)));
  });

  it("keeps a learning step exact across the change", async () => {
    // 01:55 in Oslo on 29 March 2026, five minutes before the clock jumps to 03:00.
    const now = Date.UTC(2026, 2, 29, 0, 55);
    const { engine, store } = await testApp(now);
    const deck = await engine.createDeck("x");
    await engine.addCard(deck.id, { front: "a", back: "b" });
    const run = await engine.startRun(deck.id);
    await run.rate("good");
    expect(await store.all("SELECT due FROM card")).toEqual([{ due: now + 10 * MIN }]);
  });
});

describe("a card with an interval but no review log and no FSRS data", () => {
  const card = { type: 2, due: ankiDay(12, 15), ivl: 400 };
  const next = async (pkg: TestPackage) => {
    const { engine, deck } = await imported(local(2026, 12, 15), pkg);
    return (await engine.startRun(deck.id)).intervals()!;
  };
  /** Anki's difficulty for an ease and an interval (fsrs-rs `memory_state_from_sm2`, retention 0.9, FSRS-6 w8 to w10). */
  const difficulty = (ease: number, ivl: number) =>
    Math.min(10, Math.max(1, 11 - (ease - 1) / (Math.exp(1.8722) * ivl ** -0.1666 * Math.expm1(0.1 * 0.796))));

  it.each([[2500], [1300]])("starts from its interval and ease %i, as Anki does", async (factor) => {
    const got = await next({ cards: [{ ...card, factor }] });
    const same = await next({ cards: [{ ...card, data: JSON.stringify({ s: 400, d: difficulty(factor / 1000, 400) }) }] });
    expect(got).toEqual(same);
    expect(got.good).toBeGreaterThanOrEqual(400 * DAY);
  });

  it("does so for a card that an older banki imported", async () => {
    const { engine, store, deck, clock } = await imported(local(2026, 12, 15), { cards: [card] });
    // What the older import kept: no memory. `mod` is the last time Anki touched the card.
    await store.run("UPDATE card SET stability = NULL, difficulty = NULL, last_review = NULL, modified_at = due - ?", [400 * DAY]);
    clock.set(local(2026, 12, 15));
    expect((await engine.startRun(deck.id)).intervals()!.good).toBeGreaterThanOrEqual(399 * DAY);
  });
});
