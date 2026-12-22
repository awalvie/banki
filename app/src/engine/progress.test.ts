import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { useZone } from "../test/zone";
import { createEngine } from "./engine";
import { MIN_REVIEWS, PROGRESS_DAYS } from "./progress";

/** A local time. */
const at = (month: number, day: number, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime();

const setup = async (start = at(12, 18)) => {
  const store = await memoryStore();
  let now = start;
  const clock = { now: () => now, set: (ms: number) => (now = ms) };
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  const deck = await engine.createDeck("Norsk ord");
  let n = 0;
  /** A card with this schedule. */
  const card = async (set: { state?: string; due?: number | null; last?: number | null; paused?: boolean; shows?: number } = {}, deckId = deck.id) => {
    const { id } = await engine.addCard(deckId, { front: `f${++n}`, back: "b" });
    await store.run("UPDATE card SET state = ?, due = ?, last_review = ?, suspended = ? WHERE id = ?", [
      set.state ?? "new", set.due ?? null, set.last ?? null, set.paused ? 1 : 0, id,
    ]);
    // After the flags are worked out, or they would be worked out again.
    if (set.shows !== undefined) {
      await engine.listDecks();
      await store.run("UPDATE card SET shows = ? WHERE id = ?", [set.shows, id]);
    }
    return id;
  };
  const answer = (cardId: number, time: number, rating = 3, kind = "review", ms = 1000) =>
    store.run("INSERT INTO review (card_id, reviewed_at, rating, kind, duration_ms) VALUES (?, ?, ?, ?, ?)", [cardId, time, rating, kind, ms]);
  return { store, clock, engine, deck, card, answer };
};

const cardsOf = (days: { cards: number }[]) => days.map((d) => d.cards);
/** The days that have cards, by index. */
const busy = (days: { cards: number }[]) => Object.fromEntries(cardsOf(days).flatMap((n, i) => (n ? [[i, n]] : [])));

describe("progress: what is coming", () => {
  it("counts due cards per study day, with the overdue ones today", async () => {
    const { engine, card } = await setup();
    await card({ state: "review", due: at(12, 1) }); // overdue
    await card({ state: "review", due: at(12, 19, 3, 59) }); // still today
    await card({ state: "review", due: at(12, 19, 4) });
    await card({ state: "learning", due: at(12, 18, 23) });
    await card({ state: "relearning", due: at(12, 20) });
    await card({ state: "review", due: at(12, 18 + PROGRESS_DAYS - 1) });
    await card({ state: "review", due: at(12, 18 + PROGRESS_DAYS) }); // too far
    await card(); // new cards are not in it
    await card({ state: "review", due: at(12, 18), paused: true });
    await card({ state: "review", due: at(12, 18), shows: 0 });
    const { coming } = await engine.progress();
    expect(coming).toHaveLength(PROGRESS_DAYS);
    expect(busy(coming)).toEqual({ 0: 3, 1: 1, 2: 1, [PROGRESS_DAYS - 1]: 1 });
    expect(coming[0].day).toBe(at(12, 18, 4));
    expect(coming[1].day).toBe(at(12, 19, 4));
  });
});

describe("progress: study days over a change to summer time", () => {
  useZone("Europe/Oslo");

  it.each([
    ["forward", at(3, 27), [at(3, 28, 4), at(3, 29, 4), at(3, 30, 4)]],
    ["back", at(10, 23), [at(10, 24, 4), at(10, 25, 4), at(10, 26, 4)]],
  ])("starts each day at 4 am when the clock goes %s", async (_, now, days) => {
    const { engine, card, answer, clock } = await setup(now);
    const [first, second, third] = days;
    // A minute before and at 4 am, on each side of the night the clock changes.
    await card({ state: "review", due: second - 60_000 });
    await card({ state: "review", due: second });
    await card({ state: "review", due: third - 60_000 });
    await card({ state: "review", due: third });
    const { coming } = await engine.progress();
    expect(coming.slice(1, 4).map((d) => d.day)).toEqual([first, second, third]);
    expect(busy(coming)).toEqual({ 1: 1, 2: 2, 3: 1 });

    const id = await card();
    await answer(id, second - 60_000);
    await answer(id, second);
    clock.set(third);
    const { done } = await engine.progress();
    expect(done.slice(-3).map((d) => [d.day, d.cards])).toEqual([[first, 1], [second, 1], [third, 0]]);
  });

  it("counts the interval in study days, not in hours", async () => {
    const { engine, card } = await setup(at(3, 27));
    // 21 study days, but 20 days and 23 hours: the clock goes forward between them.
    await card({ state: "review", last: at(3, 20), due: at(4, 10) });
    // 20 study days, but almost 21 days: late in one evening, early in another.
    await card({ state: "review", last: at(3, 2, 5), due: at(3, 22, 23) });
    expect((await engine.progress()).stages).toMatchObject({ long: 1, short: 1 });
  });
});

describe("progress: how well you remember", () => {
  it("counts the answers to known cards that were not Again, in the last study days", async () => {
    const { engine, card, answer } = await setup();
    const id = await card();
    const first = at(12, 18 - (PROGRESS_DAYS - 1), 4);
    await answer(id, first, 3);
    await answer(id, first - 1, 1); // the day before the window
    await answer(id, at(12, 18, 9), 1);
    await answer(id, at(12, 18, 10), 2);
    await answer(id, at(12, 18, 11), 4, "filtered");
    for (const kind of ["learn", "relearn", "cram", "manual", "reset", "rescheduled", "unknown"]) await answer(id, at(12, 17), 1, kind);
    await answer(id, at(12, 17), 0, "review"); // no button
    expect((await engine.progress()).recall).toEqual({ reviews: 4, passed: 3 });
    expect(MIN_REVIEWS).toBe(20);
  });

  it("counts a real review in banki, and not the learning before it", async () => {
    const { engine, deck, clock } = await setup();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    await (await engine.startRun(deck.id)).rate("easy");
    expect((await engine.progress()).recall.reviews).toBe(0);
    clock.set(at(12, 40));
    await (await engine.startRun(deck.id)).rate("good");
    expect((await engine.progress()).recall).toEqual({ reviews: 1, passed: 1 });
  });
});

describe("progress: where the cards stand", () => {
  it("puts each card in one place", async () => {
    const { engine, card } = await setup();
    await card();
    await card({ state: "learning", due: at(12, 18) });
    await card({ state: "relearning", due: at(12, 18) });
    await card({ state: "review", last: at(12, 1), due: at(12, 21) });
    await card({ state: "review", last: at(12, 1), due: at(12, 22) });
    await card({ state: "review", last: at(12, 1), due: at(12, 22), paused: true });
    await card({ shows: 0 });
    expect((await engine.progress()).stages).toEqual({ new: 1, learning: 2, short: 1, long: 1, paused: 1 });
  });
});

describe("progress: what you did", () => {
  it("counts each card once a day, and adds the time", async () => {
    const { engine, card, answer } = await setup();
    const one = await card();
    const two = await card();
    await answer(one, at(12, 18, 9), 1, "learn", 5000);
    await answer(one, at(12, 18, 10), 3, "learn", 2000);
    await answer(two, at(12, 18, 11), 3, "cram", 3000);
    await answer(two, at(12, 17), 3, "review", 4000);
    await answer(two, at(12, 17), 0, "manual");
    const { done } = await engine.progress();
    expect(done).toHaveLength(PROGRESS_DAYS);
    expect(done.at(-1)).toEqual({ day: at(12, 18, 4), cards: 2, ms: 10_000 });
    expect(done.at(-2)).toEqual({ day: at(12, 17, 4), cards: 1, ms: 4000 });
    expect(done.reduce((sum, d) => sum + d.cards, 0)).toBe(3);
  });
});

describe("progress: which cards", () => {
  it("is a deck with its sub-decks, or all decks, and never a deleted deck", async () => {
    const { engine, deck, card, answer } = await setup();
    const sub = await engine.createDeck("Verb", deck.id);
    const other = await engine.createDeck("World capitals");
    for (const to of [deck.id, sub.id, other.id]) await answer(await card({ state: "review", due: at(12, 18) }, to), at(12, 18, 9));
    const count = async (id?: number) => {
      const p = await engine.progress(id);
      return [p.coming[0].cards, p.stages.short, p.recall.reviews, p.done.at(-1)!.cards];
    };
    expect(await count()).toEqual([3, 3, 3, 3]);
    expect(await count(deck.id)).toEqual([2, 2, 2, 2]);
    expect(await count(sub.id)).toEqual([1, 1, 1, 1]);
    await engine.deleteDeck(deck.id);
    expect(await count()).toEqual([1, 1, 1, 1]);
    await expect(engine.progress(deck.id)).rejects.toThrow("no deck");
  });
});
