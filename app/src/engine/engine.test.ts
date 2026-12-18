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

describe("deck cards", () => {
  it("counts the cards in the deck", async () => {
    const { engine } = await setup();
    expect((await engine.createDeck("A")).cards).toBe(0);
  });
});

describe("rename", () => {
  it("renames a deck and trims the name", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Old");
    const renamed = await engine.renameDeck(deck.id, "  New name ");
    expect(renamed).toEqual({ ...deck, name: "New name" });
    expect(await engine.listDecks()).toEqual([renamed]);
  });

  it("refuses an empty name and keeps the old one", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Keep");
    await expect(engine.renameDeck(deck.id, "  ")).rejects.toThrow(/name/i);
    expect((await engine.listDecks())[0].name).toBe("Keep");
  });

  it("refuses a name over 100 characters, on rename and on create", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Keep");
    const long = "x".repeat(101);
    await expect(engine.renameDeck(deck.id, long)).rejects.toThrow(/100/);
    await expect(engine.createDeck(long)).rejects.toThrow(/100/);
    expect((await engine.createDeck("x".repeat(100))).name).toHaveLength(100);
    expect((await engine.listDecks())[0].name).toBe("Keep");
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.renameDeck(99, "x")).rejects.toThrow(/no deck/i);
  });
});

describe("cover", () => {
  it("changes the drawing and the emoji", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Pics");
    const changed = await engine.setCover(deck.id, { cover: "mist", emoji: "🔭" });
    expect(changed).toMatchObject({ id: deck.id, name: "Pics", cover: "mist", emoji: "🔭" });
    expect(await engine.listDecks()).toEqual([changed]);
  });

  it("refuses a drawing or emoji that is not built in", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Pics");
    // @ts-expect-error not a CoverId
    await expect(engine.setCover(deck.id, { cover: "nope", emoji: "🔭" })).rejects.toThrow(/cover/i);
    // @ts-expect-error not an EmojiId
    await expect(engine.setCover(deck.id, { cover: "sun", emoji: "x" })).rejects.toThrow(/emoji/i);
    expect(await engine.listDecks()).toEqual([deck]);
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.setCover(99, { cover: "sun", emoji: "📚" })).rejects.toThrow(/no deck/i);
  });
});

describe("new cards a day", () => {
  it("sets the number, zero included", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Cap");
    expect((await engine.setNewPerDay(deck.id, 25)).newPerDay).toBe(25);
    expect((await engine.setNewPerDay(deck.id, 0)).newPerDay).toBe(0);
    expect((await engine.listDecks())[0].newPerDay).toBe(0);
  });

  it.each([-1, 2.5, Number.NaN, Infinity])("refuses %s", async (n) => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Cap");
    await expect(engine.setNewPerDay(deck.id, n)).rejects.toThrow(/whole number/i);
    expect((await engine.listDecks())[0].newPerDay).toBe(10);
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.setNewPerDay(99, 5)).rejects.toThrow(/no deck/i);
  });
});

describe("delete and undo", () => {
  it("removes a deck from the list", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    const b = await engine.createDeck("B");
    await engine.deleteDeck(a.id);
    expect(await engine.listDecks()).toEqual([b]);
  });

  it("brings the deck back exactly, in its old place", async () => {
    const { engine, clock } = await setup();
    const a = await engine.createDeck("A");
    clock.set(clock.now() + 1000);
    const b = await engine.createDeck("B");
    await engine.setNewPerDay(a.id, 3);
    await engine.setCover(a.id, { cover: "peach", emoji: "🎸" });
    const before = (await engine.listDecks())[0];
    expect(before).toMatchObject({ id: a.id, newPerDay: 3, cover: "peach" });
    await engine.deleteDeck(a.id);
    const back = await engine.undeleteDeck(a.id);
    expect(back).toEqual(before);
    expect(await engine.listDecks()).toEqual([before, b]);
  });

  it("refuses to change a deleted deck", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    await expect(engine.renameDeck(a.id, "x")).rejects.toThrow(/no deck/i);
  });

  it("refuses to delete a deck twice or one that is not there", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    await expect(engine.deleteDeck(a.id)).rejects.toThrow(/no deck/i);
    await expect(engine.deleteDeck(99)).rejects.toThrow(/no deck/i);
  });

  it("refuses to bring back a deck that was not deleted", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await expect(engine.undeleteDeck(a.id)).rejects.toThrow(/not deleted/i);
  });

  it("returns the deck it deleted", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    expect(await engine.deleteDeck(a.id)).toEqual(a);
  });

  it("keeps a deleted deck for an hour when the engine starts again", async () => {
    const { store, clock, engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    clock.set(clock.now() + 59 * 60 * 1000);
    const again = await createEngine({ store, clock });
    expect((await again.undeleteDeck(a.id)).name).toBe("A");
  });

  it("drops a deleted deck for good an hour after the delete", async () => {
    const { store, clock, engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    clock.set(clock.now() + 61 * 60 * 1000);
    const again = await createEngine({ store, clock });
    await expect(again.undeleteDeck(a.id)).rejects.toThrow(/not deleted/i);
  });

  it("does not count deleted decks when it picks the next cover", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.createDeck("B");
    await engine.deleteDeck(a.id);
    expect((await engine.createDeck("C")).cover).toBe("mist");
  });

});
