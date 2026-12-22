import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apkg } from "../test/apkg";
import { testApp } from "../test/app";
import { flatDecks } from "./engine";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const PICTURE = new Uint8Array([1, 2, 3]);
const withPicture = () => apkg({ cards: [{}, { type: 2, due: 3, ivl: 5 }], values: ['<img src="a.png">', "b"], media: { "a.png": PICTURE }, reviews: [{ id: 1000, card: 5001, ease: 3 }] });

const setup = async () => {
  const app = await testApp(at(18, 10));
  const rows = async (table: string) => (await app.store.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;
  const all = async () => ({ decks: await rows("deck"), notes: await rows("note"), cards: await rows("card"), reviews: await rows("review"), media: await rows("media") });
  return { ...app, all };
};

describe("undo an import", () => {
  it("takes back the decks, cards, reviews and files that the import made, and no other", async () => {
    const { engine, all } = await setup();
    const own = await engine.createDeck("Norsk ord");
    await engine.addCard(own.id, { front: "huske", back: "to remember" });
    const before = await all();
    const result = await engine.importApkg(await withPicture());
    expect(await engine.canUndoImport(result.made!)).toBe(true);
    expect(await engine.undoImport(result.made!)).toBe(true);
    expect(await all()).toEqual(before);
    // The same file imports again, with no "already here".
    await engine.importApkg(await withPicture());
    expect((await all()).cards).toBe(before.cards + 2);
  });

  it("takes back sub-decks, also the ones that are only in a name", async () => {
    const { engine, all } = await setup();
    const before = await all();
    const result = await engine.importApkg(fixture("subdecks.apkg"));
    await engine.undoImport(result.made!);
    expect(await all()).toEqual(before);
  });

  it("keeps a file that another card uses", async () => {
    const { engine, all, store } = await setup();
    const result = await engine.importApkg(await withPicture());
    const own = await engine.createDeck("Norsk ord");
    await engine.addCard(own.id, { front: '<img src="a.png">', back: "b" });
    await engine.undoImport(result.made!);
    expect(await all()).toMatchObject({ cards: 1, media: 1 });
    expect(await store.all("SELECT name FROM media")).toEqual([{ name: "a.png" }]);
  });

  it("keeps a deck that holds a card or a sub-deck of your own", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(fixture("subdecks.apkg"));
    const decks = flatDecks(await engine.listDecks());
    const deepest = decks.reduce((a, b) => (b.path.split("::").length > a.path.split("::").length ? b : a));
    await engine.addCard(deepest.id, { front: "huske", back: "to remember" });
    const mine = await engine.createDeck("Verb", decks[0].id);
    await engine.undoImport(result.made!);
    const left = flatDecks(await engine.listDecks());
    expect(left.map((d) => d.id)).toContain(deepest.id);
    expect(left.map((d) => d.id)).toContain(mine.id);
    expect(left[0].cards).toBe(deepest.id === left[0].id || deepest.path.startsWith(`${left[0].path}::`) ? 1 : 0);
  });

  it("is not there once a card of the import was reviewed, and loses nothing", async () => {
    const { engine, all } = await setup();
    const result = await engine.importApkg(await withPicture());
    const run = await engine.startRun(result.decks[0].id);
    await run.rate("good");
    const before = await all();
    expect(await engine.canUndoImport(result.made!)).toBe(false);
    expect(await engine.undoImport(result.made!)).toBe(false);
    expect(await all()).toEqual(before);
    await run.undo();
    expect(await engine.canUndoImport(result.made!)).toBe(true);
  });

  it("is offered for a new import and for a second copy, not for an update", async () => {
    const { engine, all } = await setup();
    await engine.importApkg(fixture("reimport-v1.apkg"));
    const one = await all();
    expect((await engine.importApkg(fixture("reimport-v2.apkg"), { ifHere: "update" })).made).toBeUndefined();
    const copy = await engine.importApkg(fixture("reimport-v1.apkg"), { ifHere: "keepBoth" });
    const two = await all();
    await engine.undoImport(copy.made!);
    expect((await all()).cards).toBe(two.cards - one.cards);
    expect(await engine.canUndoImport(copy.made!)).toBe(false);
  });
});
