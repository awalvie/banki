import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { apkg } from "../test/apkg";
import { testApp } from "../test/app";
import { openFile } from "../test/memory-store";
import { flatDecks, type Engine, type Run } from "./engine";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const WORDS = ["huske", "kanskje", "selvfølgelig", "vanskelig", "bil", "billett", "koffert", "reise"];

const setup = async () => {
  const app = await testApp(at(18, 10));
  const deck = await app.engine.createDeck("Norsk ord");
  for (const front of WORDS) await app.engine.addCard(deck.id, { front, back: `${front} back` });
  return { ...app, deck };
};

/** The fronts of a run, without rating. */
const fronts = async (run: Run) => {
  const seen: string[] = [];
  for (let c = run.current(); c; c = run.current()) {
    seen.push(c.front);
    await run.skip();
  }
  return seen;
};

/** The `apkg` of the tests, with a deck preset as Anki's old files keep it. */
async function withPreset(preset: object) {
  const files = unzipSync(await apkg({ cards: [{}] }));
  const [name] = Object.keys(files).filter((n) => n.startsWith("collection"));
  const file = await openFile(files[name]);
  const [col] = await file.all<{ decks: string }>("SELECT decks FROM col");
  const decks = JSON.parse(col.decks);
  decks[10].conf = 7;
  await file.run("ALTER TABLE col ADD COLUMN dconf text");
  await file.run("UPDATE col SET decks = ?, dconf = ?", [JSON.stringify(decks), JSON.stringify({ 7: { id: 7, ...preset } })]);
  const bytes = await file.file();
  await file.close();
  return zipSync({ ...files, [name]: bytes });
}

const orderOf = async (engine: Engine) => flatDecks(await engine.listDecks())[0].newOrder;

describe("order of new cards", () => {
  it("is as added for a new deck", async () => {
    const { engine, deck } = await setup();
    expect(await orderOf(engine)).toBe("added");
    expect(await fronts(await engine.startRun(deck.id))).toEqual(WORDS);
  });

  it("mixes the cards, the same way at every read and on a later day", async () => {
    const { engine, deck, clock } = await setup();
    expect((await engine.setNewOrder(deck.id, "mixed")).newOrder).toBe("mixed");
    const mixed = await fronts(await engine.startRun(deck.id));
    expect([...mixed].sort()).toEqual([...WORDS].sort());
    expect(mixed).not.toEqual(WORDS);
    expect(mixed).not.toEqual([...WORDS].reverse());
    expect(await fronts(await engine.startRun(deck.id))).toEqual(mixed);
    clock.set(at(25, 10));
    expect(await fronts(await engine.startRun(deck.id))).toEqual(mixed);
    expect(await fronts(await engine.studyMore(deck.id, 8))).toEqual(mixed);
  });

  it("takes today's new cards from the mixed order, and keeps the rest in line after a rating", async () => {
    const { engine, deck, store } = await setup();
    await engine.setNewOrder(deck.id, "mixed");
    const all = await fronts(await engine.startRun(deck.id));
    await engine.setNewPerDay(deck.id, 3);
    const run = await engine.startRun(deck.id);
    const cards = () => store.all<{ id: number }>("SELECT * FROM card ORDER BY id");
    const before = await cards();
    const rated = run.current()!;
    expect(rated.front).toBe(all[0]);
    await run.rate("easy");
    expect(await fronts(await engine.startRun(deck.id))).toEqual(all.slice(1, 3));
    // Only the rated card was written.
    expect((await cards()).filter((c) => c.id !== rated.id)).toEqual(before.filter((c) => c.id !== rated.id));
  });

  it("is each deck's own: a sub-deck keeps its order", async () => {
    const { engine, deck } = await setup();
    const sub = await engine.createDeck("Verb", deck.id);
    for (const front of WORDS) await engine.addCard(sub.id, { front: `${front} 2`, back: "b" });
    await engine.setNewOrder(deck.id, "mixed");
    await engine.setNewPerDay(deck.id, 8);
    const seen = await fronts(await engine.startRun(deck.id));
    expect(seen.slice(8)).toEqual(WORDS.map((w) => `${w} 2`));
  });

  it.each([
    ["random", { new: { order: 0 } }, "mixed"],
    ["in order", { new: { order: 1 } }, "added"],
    ["gathered at random", { new: { order: 1 }, newGatherPriority: 3 }, "mixed"],
    ["sorted at random", { new: { order: 1 }, newSortOrder: 4 }, "mixed"],
    ["sorted by card type", { new: { order: 1 }, newSortOrder: 0 }, "added"],
  ])("reads Anki's choice: %s", async (_, preset, order) => {
    const { engine } = await testApp(at(18, 10));
    await engine.importApkg(await withPreset(preset));
    expect(await orderOf(engine)).toBe(order);
  });

  it("stays after a backup and a restore", async () => {
    const { engine, deck } = await setup();
    await engine.setNewOrder(deck.id, "mixed");
    const file = await engine.backup();
    await engine.setNewOrder(deck.id, "added");
    await engine.restore(file);
    expect(await orderOf(engine)).toBe("mixed");
  });
});
