import { describe, expect, it } from "vitest";
import { memoryStore } from "../test/memory-store";
import { createEngine } from "./engine";
import type { Clock } from "./engine";

const fixedClock = (start = Date.UTC(2026, 11, 18, 9, 0, 0)): Clock & { set(ms: number): void } => {
  let t = start;
  return { now: () => t, set: (ms) => (t = ms) };
};

const setup = async () => {
  const store = await memoryStore();
  const clock = fixedClock();
  const engine = await createEngine({ store, clock });
  return { store, clock, engine };
};

describe("decks", () => {
  it("starts with no decks", async () => {
    const { engine } = await setup();
    expect(await engine.listDecks()).toEqual([]);
  });

  it("makes a deck and reads it back with zero due and new", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Norsk ord");
    const list = await engine.listDecks();
    expect(list).toEqual([deck]);
    expect(deck).toMatchObject({ name: "Norsk ord", due: 0, new: 0, newPerDay: 10 });
    expect(deck.emoji).not.toBe("");
  });

  it("trims the name", async () => {
    const { engine } = await setup();
    expect((await engine.createDeck("  Go stdlib  ")).name).toBe("Go stdlib");
  });

  it("refuses an empty name", async () => {
    const { engine } = await setup();
    await expect(engine.createDeck("   ")).rejects.toThrow(/name/i);
    expect(await engine.listDecks()).toEqual([]);
  });

  it("lists decks in the order they were made", async () => {
    const { engine, clock } = await setup();
    await engine.createDeck("B");
    clock.set(clock.now() + 1000);
    await engine.createDeck("A");
    expect((await engine.listDecks()).map((d) => d.name)).toEqual(["B", "A"]);
  });

  it("stamps a deck with the clock", async () => {
    const { engine, clock } = await setup();
    const deck = await engine.createDeck("Capitals");
    expect(deck.createdAt).toBe(clock.now());
  });

  it("gives each deck its own id", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("Same");
    const b = await engine.createDeck("Same");
    expect(a.id).not.toBe(b.id);
  });

  it("keeps decks when the engine starts again on the same store", async () => {
    const { store, clock, engine } = await setup();
    await engine.createDeck("Kept");
    const again = await createEngine({ store, clock });
    expect((await again.listDecks()).map((d) => d.name)).toEqual(["Kept"]);
  });

  it("makes two decks at once and returns each one correctly", async () => {
    const { engine } = await setup();
    const [a, b] = await Promise.all([engine.createDeck("A"), engine.createDeck("B")]);
    expect([a.name, b.name]).toEqual(["A", "B"]);
    expect(a.id).not.toBe(b.id);
    expect((await engine.listDecks()).map((d) => d.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("rotates the cover drawing", async () => {
    const { engine } = await setup();
    const covers = [];
    for (const n of ["1", "2", "3", "4"]) covers.push((await engine.createDeck(n)).cover);
    expect(covers).toEqual(["sun", "mist", "peach", "sun"]);
  });

  it("refuses a cover the app does not know", async () => {
    const { store } = await setup();
    await expect(
      store.run("INSERT INTO deck (name, emoji, cover, new_per_day, created_at) VALUES ('x', 'x', 'nope', 1, 0)"),
    ).rejects.toThrow();
  });
});
