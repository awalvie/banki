import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";

const setup = async () => {
  const store = await memoryStore();
  const clock = { now: () => Date.now() };
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  const deck = await engine.createDeck("Norsk ord");
  const add = (front: string, back: string, to = deck.id) => engine.addCard(to, { front, back });
  const find = async (query: string, limit = 5) => (await engine.findCards(query, { limit })).map((c) => c.front);
  return { store, engine, deck, add, find };
};

describe("find cards in every deck", () => {
  it("finds by the words of either side, in all decks and sub-decks", async () => {
    const { engine, add, find, deck } = await setup();
    const sub = await engine.createDeck("Verb", deck.id);
    const other = await engine.createDeck("World capitals");
    await add("huske", "to remember");
    await add("å bo", "to live", sub.id);
    await add("Norway", "Oslo, where people live", other.id);
    expect(await find("live")).toEqual(["å bo", "Norway"]);
    expect(await find("remem")).toEqual(["huske"]);
    expect(await find("xyz")).toEqual([]);
  });

  it("wants every word, and at least 2 characters", async () => {
    const { add, find } = await setup();
    await add("å glede seg til", "to look forward to");
    expect(await find("glede forward")).toEqual(["å glede seg til"]);
    expect(await find("glede maybe")).toEqual([]);
    expect(await find("g")).toEqual([]);
    expect(await find("  g ")).toEqual([]);
  });

  it("matches å and Å, also when a deck writes it as a and a ring", async () => {
    const { add, find } = await setup();
    await add("Å bo", "to live");
    await add("a\u030A lese", "to read");
    expect(await find("å ")).toEqual([]);
    expect(await find("å bo")).toEqual(["Å bo"]);
    expect((await find("Å LESE")).length).toBe(1);
    expect((await find("a\u030A bo")).length).toBe(1);
  });

  it("puts the front first: the whole word, then a start, then a part, then the back", async () => {
    const { add, find } = await setup();
    await add("maybe", "hus");
    await add("sjokoladehus", "chocolate house");
    await add("huske", "to remember");
    await add("et hus", "a house");
    await add("hus", "house");
    expect(await find("hus")).toEqual(["hus", "huske", "et hus", "sjokoladehus", "maybe"]);
    expect(await find("hus", 2)).toEqual(["hus", "huske"]);
  });

  it("finds paused cards and cards banki cannot show, and none of a deleted deck", async () => {
    const { engine, store, deck, add, find } = await setup();
    const paused = await add("huske", "to remember");
    await engine.setPaused([paused.id], true);
    const hidden = await add("hus", "house");
    await store.run("UPDATE card SET shows = 0 WHERE id = ?", [hidden.id]);
    expect(await find("hus")).toEqual(["hus", "huske"]);
    await engine.deleteDeck(deck.id);
    expect(await find("hus")).toEqual([]);
  });

  it("finds the words of an imported template, and reads them again after a write", async () => {
    const { engine, find } = await setup();
    await engine.importApkg(new Uint8Array(readFileSync(new URL("../../tests/fixtures/apkg/templates.apkg", import.meta.url))));
    expect((await find("capital of")).length).toBeGreaterThan(0);
    const [card] = await engine.findCards("katt", { limit: 1 });
    await engine.deleteCard(card.id);
    expect((await engine.findCards("katt", { limit: 5 })).map((c) => c.id)).not.toContain(card.id);
  });

  it("gives nothing when the answer is not wanted any more", async () => {
    const { engine, add } = await setup();
    await add("huske", "to remember");
    const abort = new AbortController();
    const found = engine.findCards("huske", { limit: 5, signal: abort.signal });
    abort.abort();
    expect(await found).toEqual([]);
  });
});
