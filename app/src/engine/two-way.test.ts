import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { sha1 } from "./crypto";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const hex = async (bytes: Uint8Array) => Array.from(await sha1(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

const setup = async () => {
  const app = await testApp(NOW);
  const deck = await app.engine.createDeck("Norsk ord");
  return { ...app, deck };
};

describe("a two-way card", () => {
  it("is one note with two cards, front to back and back to front", async () => {
    const { engine, store, deck } = await setup();
    const first = await engine.addCard(deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    expect(await store.all("SELECT kind FROM note")).toEqual([{ kind: "reversed" }]);
    const cards = await engine.listCards(deck.id);
    expect(cards.map((c) => [c.front, c.back])).toEqual([["huske", "to remember"], ["to remember", "huske"]]);
    expect(cards.map((c) => [c.linked, c.cardsChanged])).toEqual([[true, 2], [true, 2]]);
    expect(first.id).toBe(cards[0].id);
  });

  it("an edit of either card changes both", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    const [, second] = await engine.listCards(deck.id);
    await engine.editCard(second.id, { front: "to recall" });
    expect((await engine.listCards(deck.id)).map((c) => [c.front, c.back])).toEqual([["huske", "to recall"], ["to recall", "huske"]]);
  });

  it("a delete of one card leaves the other, and Undo brings it back", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    const [first] = await engine.listCards(deck.id);
    const gone = await engine.deleteCard(first.id);
    expect((await engine.listCards(deck.id)).map((c) => [c.front, c.linked])).toEqual([["to remember", false]]);
    await gone.undo();
    expect(await engine.countCards(deck.id)).toBe(2);
  });

  it("adds nothing when the deck is gone", async () => {
    const { engine, store } = await setup();
    await expect(engine.addCard(999, { front: "a", back: "b" }, { reversed: true })).rejects.toThrow();
    expect(await store.all("SELECT * FROM note")).toEqual([]);
  });
});

describe("a picture added in banki", () => {
  it("is named by its content, as Anki names a pasted picture", async () => {
    const { engine } = await setup();
    expect(await engine.pictureName(png, "png")).toBe(`paste-${await hex(png)}.png`);
  });

  it("does not take the name of another file", async () => {
    const { engine, store } = await setup();
    const name = `paste-${await hex(png)}.png`;
    await store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", [name, new Uint8Array([9])]);
    expect(await engine.pictureName(png, "png")).toBe(`paste-${await hex(png)}-2.png`);
  });

  it("is stored with the card that shows it, and a side with only a picture is not empty", async () => {
    const { engine, store, deck } = await setup();
    const name = await engine.pictureName(png, "png");
    const card = await engine.addCard(deck.id, { front: `<img src="${name}">`, back: "a house" }, { pictures: [{ name, bytes: png }] });
    expect(card.front).toBe(`<img src="${name}">`);
    expect((await engine.media([name])).get(name)).toEqual({ bytes: png, type: "image/png" });
    expect(await store.all("SELECT name FROM media")).toEqual([{ name }]);
  });

  it("is not stored when no field shows it, or the card is not saved", async () => {
    const { engine, store, deck } = await setup();
    const name = await engine.pictureName(png, "png");
    await engine.addCard(deck.id, { front: "a", back: "b" }, { pictures: [{ name, bytes: png }] });
    await expect(engine.addCard(999, { front: `<img src="${name}">`, back: "b" }, { pictures: [{ name, bytes: png }] })).rejects.toThrow();
    expect(await store.all("SELECT name FROM media")).toEqual([]);
  });

  it("is stored by an edit too", async () => {
    const { engine, store, deck } = await setup();
    const card = await engine.addCard(deck.id, { front: "hus", back: "house" });
    const name = await engine.pictureName(png, "png");
    await engine.editCard(card.id, { back: `house<br><img src="${name}">` }, [{ name, bytes: png }]);
    expect(await store.all("SELECT name FROM media")).toEqual([{ name }]);
  });

  it("refuses a name that is not a plain picture name", async () => {
    const { engine, deck } = await setup();
    for (const name of ["../a.png", "a.html"]) {
      await expect(engine.addCard(deck.id, { front: `<img src="${name}">`, back: "b" }, { pictures: [{ name, bytes: png }] })).rejects.toThrow();
    }
  });
});

describe("export of a card made in banki", () => {
  it("keeps a two-way note and its picture, as Basic (and reversed card)", async () => {
    const a = await setup();
    const name = await a.engine.pictureName(png, "png");
    await a.engine.addCard(a.deck.id, { front: `<img src="${name}">`, back: "hus" }, { reversed: true, pictures: [{ name, bytes: png }] });
    await a.engine.addCard(a.deck.id, { front: "huske", back: "to remember" });
    const exported = await a.engine.exportApkg(a.deck.id);

    const b = await testApp(NOW);
    await b.engine.importApkg(exported);
    const [deck] = await b.engine.listDecks();
    const show = async (app: typeof a, id: number) => (await app.engine.listCards(id)).map((c) => [c.front, c.back, c.linked, c.kind]).sort();
    expect(await show(b as typeof a, deck.id)).toEqual(await show(a, a.deck.id));
    expect(await b.store.all("SELECT kind, json_extract(source, '$.name') AS type FROM note ORDER BY kind")).toEqual([
      { kind: "basic", type: "Basic" },
      { kind: "reversed", type: "Basic (and reversed card)" },
    ]);
    expect((await b.engine.media([name])).get(name)?.bytes).toEqual(png);
  });

  it("keeps the second card alone after the first was deleted", async () => {
    const a = await setup();
    await a.engine.addCard(a.deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    await a.engine.deleteCard((await a.engine.listCards(a.deck.id))[0].id);
    const b = await testApp(NOW);
    await b.engine.importApkg(await a.engine.exportApkg(a.deck.id));
    const [deck] = await b.engine.listDecks();
    expect((await b.engine.listCards(deck.id)).map((c) => [c.front, c.back])).toEqual([["to remember", "huske"]]);
  });
});

describe("the cards of one note in a review", () => {
  const asked = async (engine: Awaited<ReturnType<typeof setup>>["engine"], deckId: number) => {
    const run = await engine.startRun(deckId);
    const fronts: string[] = [];
    for (let card = run.current(); card; card = run.current()) {
      fronts.push(card.front);
      await run.rate("easy");
    }
    return { fronts, run };
  };

  it("come with five other cards between them", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "hus", back: "house" }, { reversed: true });
    for (const n of [1, 2, 3, 4, 5, 6]) await engine.addCard(deck.id, { front: `front ${n}`, back: `back ${n}` });
    expect((await asked(engine, deck.id)).fronts).toEqual(["hus", "front 1", "front 2", "front 3", "front 4", "front 5", "house", "front 6"]);
  });

  it("come as far apart as a short run lets them, and none is left out", async () => {
    const { engine, deck } = await setup();
    for (const [front, back] of [["hus", "house"], ["bok", "book"]]) await engine.addCard(deck.id, { front, back }, { reversed: true });
    expect((await asked(engine, deck.id)).fronts).toEqual(["hus", "bok", "house", "book"]);
  });

  it("come one after the other when there is nothing else", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "hus", back: "house" }, { reversed: true });
    expect((await asked(engine, deck.id)).fronts).toEqual(["hus", "house"]);
  });

  it("go back in the same order with Undo", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "hus", back: "house" }, { reversed: true });
    await engine.addCard(deck.id, { front: "bok", back: "book" });
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    expect(run.current()?.front).toBe("bok");
    await run.undo();
    expect(run.current()?.front).toBe("hus");
    await run.rate("easy");
    expect(run.current()?.front).toBe("bok");
  });
});
