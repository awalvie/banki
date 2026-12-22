import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine } from "./engine";
import { makeImporter } from "./import/import-apkg";

async function setup() {
  const store = await memoryStore();
  const clock = { now: () => Date.parse("2026-12-01T10:00:00Z") };
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  const norsk = await engine.createDeck("Norsk");
  const verb = await engine.createDeck("Verb", norsk.id);
  return { store, engine, norsk, verb };
}

describe("the cards of a deck as rows", () => {
  it("gives every card banki can show, with its deck from the one asked for", async () => {
    const { engine, store, norsk, verb } = await setup();
    await engine.addCard(verb.id, { front: "huske", back: "to remember" });
    const card = await engine.addCard(norsk.id, { front: "hus", back: "house" });
    await engine.setPaused([card.id], true);
    const hidden = await engine.addCard(norsk.id, { front: "no", back: "show" });
    await store.run("UPDATE card SET shows = 0 WHERE id = ?", [hidden.id]);
    expect(await engine.deckRows(norsk.id)).toEqual([
      { front: "hus", back: "house", tags: [], deck: "Norsk" },
      { front: "huske", back: "to remember", tags: [], deck: "Norsk::Verb" },
    ]);
    expect((await engine.deckRows(verb.id)).map((r) => r.deck)).toEqual(["Verb"]);
  });
});

describe("the card that has this front", () => {
  it("compares the words, in the deck and below it", async () => {
    const { engine, norsk, verb } = await setup();
    const other = await engine.createDeck("Other");
    const card = await engine.addCard(verb.id, { front: "<b>Å huske</b>", back: "to remember" });
    expect((await engine.sameFront(norsk.id, "å  huske"))?.id).toBe(card.id);
    expect((await engine.sameFront(norsk.id, "A\u030a&nbsp;huske"))?.id).toBe(card.id);
    expect(await engine.sameFront(norsk.id, "å huske", card.id)).toBeNull();
    expect(await engine.sameFront(norsk.id, "huske")).toBeNull();
    expect(await engine.sameFront(other.id, "å huske")).toBeNull();
    expect(await engine.sameFront(norsk.id, '<img src="a.png">')).toBeNull();
  });

  it("sees a card that was added or edited since the last look", async () => {
    const { engine, norsk } = await setup();
    expect(await engine.sameFront(norsk.id, "hus")).toBeNull();
    const card = await engine.addCard(norsk.id, { front: "hus", back: "house" });
    expect((await engine.sameFront(norsk.id, "hus"))?.id).toBe(card.id);
    await engine.editCard(card.id, { front: "hytte" });
    expect(await engine.sameFront(norsk.id, "hus")).toBeNull();
  });
});
