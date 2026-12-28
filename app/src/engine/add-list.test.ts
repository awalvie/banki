import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { parseList } from "./import/list";
import type { Store } from "./store";

const START = Date.UTC(2026, 11, 22, 12);
const cards = (text: string) => parseList(text).cards;
const texts = async (engine: Awaited<ReturnType<typeof testApp>>["engine"], deckId: number) => (await engine.listCards(deckId)).map((c) => [c.front, c.back]);

describe("addList", () => {
  it("makes a new deck with the cards, in the order of the list", async () => {
    const { engine } = await testApp(START);
    const done = await engine.addList({ cards: cards("hus\thouse\nsky\tcloud"), deck: { name: " Norsk " } });
    expect(done).toMatchObject({ added: 2, skipped: 0 });
    expect(await engine.listDecks()).toMatchObject([{ id: done.deckId, name: "Norsk", cards: 2, new: 2 }]);
    expect(await texts(engine, done.deckId)).toEqual([["hus", "house"], ["sky", "cloud"]]);
  });

  it("skips a card the deck or a sub-deck has, and a line the list has twice", async () => {
    const { engine, store } = await testApp(START);
    const deck = await engine.createDeck("Norsk");
    const sub = await engine.createDeck("Verb");
    await store.run("UPDATE deck SET parent_id = ? WHERE id = ?", [deck.id, sub.id]);
    await engine.addCard(deck.id, { front: "hus", back: "house" });
    await engine.addCard(sub.id, { front: "gå", back: "walk" });
    const done = await engine.addList({ cards: cards("hus\thouse\ngå\twalk\nhus\ta house\nsky\tcloud\nsky\tcloud"), deck: { id: deck.id } });
    expect(done).toMatchObject({ added: 2, skipped: 3 });
    expect((await engine.listCards(deck.id)).map((c) => c.back)).toEqual(["house", "walk", "a house", "cloud"]);
  });

  it("sees the front of the second card of a two-way note as it shows", async () => {
    const { engine, store } = await testApp(START);
    const deck = await engine.createDeck("Norsk");
    const card = await engine.addCard(deck.id, { front: "hus", back: "house" });
    await store.run("UPDATE note SET kind = 'reversed'");
    await store.run("UPDATE card SET ord = 1 WHERE id = ?", [card.id]);
    expect(await engine.addList({ cards: cards("house\thus"), deck: { id: deck.id } })).toMatchObject({ added: 0, skipped: 1 });
  });

  it("says before which cards are new, as addList then does", async () => {
    const { engine } = await testApp(START);
    const deck = await engine.createDeck("Norsk");
    await engine.addCard(deck.id, { front: "hus", back: "house" });
    const list = cards("hus\thouse\nsky\tcloud\nsky\tcloud");
    const { fresh, there } = (await engine.listCheck(deck.id))(list);
    expect(fresh.map((c) => c.front)).toEqual(["sky"]);
    expect(there.map((c) => c.front)).toEqual(["hus", "sky"]);
    expect((await engine.listCheck(null))(list).fresh.map((c) => c.front)).toEqual(["hus", "sky"]);
    expect(await engine.addList({ cards: list, deck: { id: deck.id } })).toMatchObject({ added: 1, skipped: 2 });
  });

  it("writes nothing, not even a deck, when every card is there", async () => {
    const { engine } = await testApp(START);
    const deck = await engine.createDeck("Norsk");
    await engine.addCard(deck.id, { front: "hus", back: "house" });
    let changes = 0;
    engine.onContentChange(() => changes++);
    const done = await engine.addList({ cards: cards("hus\thouse"), deck: { id: deck.id } });
    expect(done).toMatchObject({ added: 0, skipped: 1 });
    expect(changes).toBe(0);
  });

  it("takes the rules of a card and a deck: no empty side, no empty name, a deck that is there", async () => {
    const { engine } = await testApp(START);
    await expect(engine.addList({ cards: [{ front: "a", back: " ", tags: [] }], deck: { name: "X" } })).rejects.toThrow("A card needs a back.");
    await expect(engine.addList({ cards: cards("a\tb"), deck: { name: " " } })).rejects.toThrow("A deck needs a name.");
    await expect(engine.addList({ cards: cards("a\tb"), deck: { id: 99 } })).rejects.toThrow("There is no deck with that id.");
    expect(await engine.listDecks()).toEqual([]);
  });

  it("is one transaction: a failure leaves no deck and no card", async () => {
    let fail = false;
    const { engine } = await testApp(START, (store): Store => ({ ...store, batch: (s) => store.batch(fail ? [...s, { sql: "nope" }] : s) }));
    fail = true;
    await expect(engine.addList({ cards: cards("a\tb"), deck: { name: "X" } })).rejects.toThrow();
    expect(await engine.listDecks()).toEqual([]);
  });

  it("keeps the tags of the list on the note", async () => {
    const { engine, store } = await testApp(START);
    await engine.addList({ cards: cards("#separator:tab\n#tags:a b\nhus\thouse"), deck: { name: "X" } });
    expect(await store.all("SELECT tags FROM note")).toEqual([{ tags: '["a","b"]' }]);
  });
});

describe("addList undo", () => {
  it("takes the list and its new deck back", async () => {
    const { engine, store } = await testApp(START);
    const done = await engine.addList({ cards: cards("hus\thouse\nsky\tcloud"), deck: { name: "Norsk" } });
    let changes = 0;
    engine.onContentChange(() => changes++);
    expect(await done.undo()).toEqual({ kept: 0 });
    expect(changes).toBe(1);
    expect(await engine.listDecks()).toEqual([]);
    expect(await store.all("SELECT COUNT(*) AS n FROM note")).toEqual([{ n: 0 }]);
  });

  it("leaves a deck that was here, and its cards", async () => {
    const { engine } = await testApp(START);
    const deck = await engine.createDeck("Norsk");
    await engine.addCard(deck.id, { front: "old", back: "card" });
    const done = await engine.addList({ cards: cards("hus\thouse"), deck: { id: deck.id } });
    await done.undo();
    expect(await texts(engine, deck.id)).toEqual([["old", "card"]]);
  });

  it("keeps a card the user rated or edited since, and the deck with a card added since", async () => {
    const { engine, clock } = await testApp(START);
    const done = await engine.addList({ cards: cards("a\t1\nb\t2\nc\t3"), deck: { name: "X" } });
    clock.pass(1000);
    const [, edited] = await engine.listCards(done.deckId);
    await (await engine.startRun(done.deckId)).rate("good");
    await engine.editCard(edited.id, { back: "two" });
    await engine.addCard(done.deckId, { front: "d", back: "4" });
    expect(await done.undo()).toEqual({ kept: 2 });
    expect((await engine.listCards(done.deckId)).map((c) => c.front)).toEqual(["a", "b", "d"]);
  });

  it("can be asked twice", async () => {
    const { engine } = await testApp(START);
    const done = await engine.addList({ cards: cards("a\t1"), deck: { name: "X" } });
    await done.undo();
    expect(await done.undo()).toEqual({ kept: 0 });
  });
});
