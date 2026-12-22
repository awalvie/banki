/** Move cards and decks, make sub-decks, and act on many cards. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine, flatDecks, type Engine } from "./engine";
import { makeImporter } from "./import/import-apkg";
import { readApkg } from "./apkg/read-apkg";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const EXPORTED = Date.parse("2026-12-01T10:00:00Z");

const setup = async () => {
  const clock = { time: EXPORTED, now: () => clock.time };
  const store = await memoryStore();
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  return { store, clock, engine };
};
type App = Awaited<ReturnType<typeof setup>>;

const paths = async (engine: Engine) => flatDecks(await engine.listDecks()).map((d) => d.path).sort();
const tree = async (engine: Engine) => flatDecks(await engine.listDecks()).map((d) => `${d.path} ${d.cards}`).sort();
const deckAt = async (engine: Engine, path: string) => flatDecks(await engine.listDecks()).find((d) => d.path === path)!;
/** Every row of the card, note and review tables. An Undo gives these back exactly. */
const rows = async ({ store }: App) => ({
  cards: await store.all("SELECT * FROM card ORDER BY id"),
  notes: await store.all("SELECT * FROM note ORDER BY id"),
  reviews: await store.all("SELECT * FROM review ORDER BY id"),
  decks: await store.all("SELECT id, name, parent_id, deleted_at FROM deck ORDER BY id"),
});
const withCards = async (n: number) => {
  const app = await setup();
  const from = await app.engine.createDeck("From");
  const to = await app.engine.createDeck("To");
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push((await app.engine.addCard(from.id, { front: `f${i}`, back: `b${i}` })).id);
  return { ...app, from, to, ids };
};

describe("move cards", () => {
  it("moves them with their schedule, history, pause, flags and place in line, and Undo is exact", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("basic-new.apkg"));
    const to = await app.engine.createDeck("Other");
    const from = await deckAt(app.engine, "Norsk ord");
    const run = await app.engine.startRun(from.id);
    await run.rate("easy");
    const ids = await app.engine.cardIds(from.id);
    await app.engine.setPaused([ids[1]], true);
    await app.store.run("UPDATE card SET flags = 3 WHERE id = ?", [ids[2]]);
    const before = await rows(app);

    const moved = await app.engine.moveCards(ids.slice(0, 3), to.id);
    expect(moved.ids).toEqual(ids.slice(0, 3));
    expect(await tree(app.engine)).toEqual(["Norsk ord 2", "Other 3"]);
    const after = await rows(app);
    expect(after.cards.map(({ deck_id: _, ...c }) => c)).toEqual(before.cards.map(({ deck_id: _, ...c }) => c));
    expect([after.notes, after.reviews]).toEqual([before.notes, before.reviews]);

    await moved.undo();
    expect(await rows(app)).toEqual(before);
  });

  it("counts only the cards that were not there, and tells the listeners, on Undo too", async () => {
    const { engine, from, to, ids } = await withCards(2);
    await engine.moveCards([ids[0]], to.id);
    let changes = 0;
    engine.onContentChange(() => changes++);
    const moved = await engine.moveCards(ids, to.id);
    expect(moved.ids).toEqual([ids[1]]);
    await moved.undo();
    expect(changes).toBe(2);
    expect((await engine.listCards(from.id)).map((c) => c.id)).toEqual([ids[1]]);
  });

  it("refuses a deck that is not there", async () => {
    const { engine, to, ids } = await withCards(1);
    await engine.deleteDeck(to.id);
    await expect(engine.moveCards(ids, to.id)).rejects.toThrow("There is no deck with that id.");
  });

  it("Undo refuses when the deck the cards came from is deleted", async () => {
    const { engine, from, to, ids } = await withCards(1);
    const moved = await engine.moveCards(ids, to.id);
    await engine.deleteDeck(from.id);
    await expect(moved.undo()).rejects.toThrow("There is no deck with that id.");
    expect((await engine.listCards(to.id))).toHaveLength(1);
  });

  it("takes 5,000 ids in one call", async () => {
    const { engine, from, to, ids } = await withCards(2);
    const many = [...ids, ...Array.from({ length: 40_000 }, (_, i) => 1000 + i)];
    expect((await engine.moveCards(many, to.id)).ids).toEqual(ids);
    await engine.setPaused(many, true);
    await (await engine.deleteCards(many)).undo();
    expect(await engine.countCards(from.id)).toBe(0);
  });
});

describe("an open review run", () => {
  it("goes on after its cards are moved or deleted", async () => {
    const { engine, from, to, ids } = await withCards(3);
    const run = await engine.startRun(from.id);
    await engine.moveCards(ids, to.id);
    await run.refresh();
    expect(run.current()?.id).toBe(ids[0]);
    await run.rate("easy");
    await engine.deleteCards([ids[1], ids[2]]);
    await run.refresh();
    expect(run.current()).toBeNull();
    expect(await run.undo()).toMatchObject({ card: { id: ids[0], deckId: to.id } });
  });
});

describe("pause many", () => {
  it("gives the ids it changed, so Undo changes only those", async () => {
    const { engine, ids } = await withCards(3);
    await engine.setPaused([ids[0]], true);
    expect(await engine.setPaused(ids, true)).toEqual([ids[1], ids[2]]);
    await engine.setPaused([ids[1], ids[2]], false);
    expect(await Promise.all(ids.map(async (id) => (await engine.getCard(id))!.paused))).toEqual([true, false, false]);
  });
});

describe("delete many", () => {
  it("Undo gives back every row as it was", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const [deck] = await app.engine.listDecks();
    const run = await app.engine.startRun(deck.id);
    await run.rate("easy");
    await run.rate("good");
    const before = await rows(app);
    const ids = await app.engine.cardIds(deck.id);

    const gone = await app.engine.deleteCards(ids);
    expect(gone.count).toBe(ids.length);
    expect(await rows(app)).toMatchObject({ cards: [], notes: [], reviews: [] });
    await gone.undo();
    expect(await rows(app)).toEqual(before);
  });

  it("Undo works when new cards took the ids, and when one card of a note stayed", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const [deck] = await app.engine.listDecks();
    const ids = await app.engine.cardIds(deck.id);
    const fronts = async () => (await app.engine.listCards(deck.id)).map((c) => c.front).sort();
    const was = await fronts();
    const gone = await app.engine.deleteCards(ids.slice(1));
    await app.engine.addCard(deck.id, { front: "zz", back: "zz" });
    await gone.undo();
    expect(await fronts()).toEqual([...was, "zz"].sort());
    expect(await app.store.all("SELECT COUNT(*) AS n FROM note")).toEqual([{ n: new Set((await app.store.all<{ note_id: number }>("SELECT note_id FROM card")).map((c) => c.note_id)).size }]);
  });

  it("5,000 cards go and come back", async () => {
    const app = await withCards(0);
    const { engine, from, store } = app;
    await store.batch(Array.from({ length: 5000 }, (_, i) => ({
      sql: "INSERT INTO card_in (guid, kind, fields, field_names, tags, mod, deck_id, ord, state, created_at) VALUES (?, 'basic', ?, '[\"Front\",\"Back\"]', '[]', 0, ?, 0, 'new', 0)",
      params: [`g${i}`, JSON.stringify([`f${i}`, "b"]), from.id],
    })));
    const ids = await engine.cardIds(from.id);
    expect(ids).toHaveLength(5000);
    const gone = await engine.deleteCards(ids);
    expect(await engine.countCards(from.id)).toBe(0);
    await gone.undo();
    expect(await engine.cardIds(from.id)).toEqual(ids);
  });
});

describe("cardIds", () => {
  it("is every card that the search and the filter match, not one page", async () => {
    const { engine, from, ids } = await withCards(12);
    expect(await engine.cardIds(from.id)).toEqual(ids);
    expect(await engine.cardIds(from.id, "F1")).toEqual([ids[1], ids[10], ids[11]]);
    await engine.setPaused([ids[10]], true);
    expect(await engine.cardIds(from.id, "f1", { paused: true })).toEqual([ids[10]]);
  });
});

describe("two cards of one note in different decks", () => {
  const split = async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const [deck] = await app.engine.listDecks();
    const other = await app.engine.createDeck("Other");
    const cards = await app.engine.listCards(deck.id);
    const one = cards.find((c) => c.linked)!;
    await app.engine.moveCards([one.id], other.id);
    return { ...app, deck, other, one: (await app.engine.getCard(one.id))!, cards };
  };

  it("an edit changes both, and delete and Undo work", async () => {
    const { engine, deck, other, one } = await split();
    await engine.editCard(one.id, { front: "changed" });
    expect((await engine.listCards(deck.id, "changed")).length).toBe(1);
    const gone = await engine.deleteCard(one.id);
    expect(await engine.countCards(other.id)).toBe(0);
    await gone.undo();
    expect((await engine.getCard(one.id))!.deckId).toBe(other.id);
  });

  it("export of each deck has its own card, and Update it of both changes nothing", async () => {
    const { engine, deck, other } = await split();
    const a = await engine.exportApkg(deck.id);
    const b = await engine.exportApkg(other.id);
    const count = await engine.countCards(deck.id);
    expect((await readApkg(a, { openStore: openFile })).cards).toHaveLength(count);
    expect((await readApkg(b, { openStore: openFile })).cards).toHaveLength(1);
    const before = await tree(engine);
    for (const file of [a, b, bytesOf("reversed-and-typein.apkg")]) {
      expect((await engine.importApkg(file, { ifHere: "update" })).update).toMatchObject({ added: 0 });
    }
    expect(await tree(engine)).toEqual(before);
  });
});

describe("move a deck", () => {
  it("moves it under another and to the top, with its sub-decks, and Undo is exact", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("subdecks.apkg"));
    const lang = await app.engine.createDeck("Languages");
    const norsk = await deckAt(app.engine, "Norsk");
    const before = await rows(app);
    const moved = await app.engine.moveDeck(norsk.id, lang.id);
    expect(await paths(app.engine)).toEqual(["Languages", "Languages::Norsk", "Languages::Norsk::Substantiv", "Languages::Norsk::Verb"]);
    expect((await deckAt(app.engine, "Languages")).cards).toBe(6);
    await moved.undo();
    expect(await rows(app)).toEqual(before);

    const verb = await deckAt(app.engine, "Norsk::Verb");
    await app.engine.moveDeck(verb.id, null);
    expect(await paths(app.engine)).toContain("Verb");
  });

  it("cannot go inside itself or a deck below it", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const norsk = await deckAt(engine, "Norsk");
    const verb = await deckAt(engine, "Norsk::Verb");
    for (const parent of [norsk.id, verb.id]) await expect(engine.moveDeck(norsk.id, parent)).rejects.toThrow("A deck can't go inside itself.");
    expect(await paths(engine)).toEqual(["Norsk", "Norsk::Substantiv", "Norsk::Verb"]);
  });

  it("gets (2) where its name is taken, as an import does", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("Verb");
    const b = await engine.createDeck("Norsk");
    await engine.createDeck("Verb", b.id);
    const moved = await engine.moveDeck(a.id, b.id);
    expect(moved.deck.name).toBe("Verb (2)");
    await moved.undo();
    expect(await paths(engine)).toEqual(["Norsk", "Norsk::Verb", "Verb"]);
  });
});

describe("a new sub-deck", () => {
  it("sits in its parent, and gets (2) when a sibling has the name", async () => {
    const { engine } = await setup();
    const top = await engine.createDeck("Norsk");
    const sub = await engine.createDeck("Verb", top.id);
    expect(sub.parentId).toBe(top.id);
    expect((await engine.createDeck("Verb", top.id)).name).toBe("Verb (2)");
    expect((await engine.renameDeck((await engine.createDeck("x", top.id)).id, "Verb")).name).toBe("Verb (3)");
    expect((await engine.renameDeck(sub.id, "Verb")).name).toBe("Verb");
  });

  it("is refused under a deck that is gone", async () => {
    const { engine } = await setup();
    const top = await engine.createDeck("Norsk");
    await engine.deleteDeck(top.id);
    await expect(engine.createDeck("Verb", top.id)).rejects.toThrow("There is no deck with that id.");
  });
});

describe("Update it after a move", () => {
  const imported = async (file: string) => {
    const app = await setup();
    await app.engine.importApkg(bytesOf(file));
    return app;
  };
  const update = (app: App, file: string) => app.engine.importApkg(bytesOf(file), { ifHere: "update" });

  it("does not put moved cards back or make copies", async () => {
    const app = await imported("basic-new.apkg");
    const deck = await deckAt(app.engine, "Norsk ord");
    const other = await app.engine.createDeck("Other");
    await app.engine.moveCards((await app.engine.cardIds(deck.id)).slice(0, 4), other.id);
    expect((await update(app, "basic-new.apkg")).update).toMatchObject({ added: 0 });
    expect(await tree(app.engine)).toEqual(["Norsk ord 1", "Other 4"]);
  });

  it("does not bring back a deleted deck whose cards are all elsewhere", async () => {
    const app = await imported("basic-new.apkg");
    const deck = await deckAt(app.engine, "Norsk ord");
    const other = await app.engine.createDeck("Other");
    await app.engine.moveCards(await app.engine.cardIds(deck.id), other.id);
    await app.engine.deleteDeck(deck.id);
    const result = await update(app, "basic-new.apkg");
    expect(await tree(app.engine)).toEqual(["Other 5"]);
    expect(result.decks.map((d) => d.id)).toEqual([other.id]);
  });

  it("does not bring back the old parent of a moved deck", async () => {
    const app = await imported("subdecks.apkg");
    const lang = await app.engine.createDeck("Languages");
    await app.engine.moveDeck((await deckAt(app.engine, "Norsk")).id, lang.id);
    const before = await tree(app.engine);
    await update(app, "subdecks.apkg");
    expect(await tree(app.engine)).toEqual(before);
  });

  it("does not bring back a parent after its sub-decks moved out and it was deleted", async () => {
    const app = await imported("subdecks.apkg");
    const norsk = await deckAt(app.engine, "Norsk");
    const other = await app.engine.createDeck("Other");
    await app.engine.moveDeck((await deckAt(app.engine, "Norsk::Verb")).id, null);
    await app.engine.moveDeck((await deckAt(app.engine, "Norsk::Substantiv")).id, null);
    await app.engine.moveCards(await app.engine.cardIds(norsk.id), other.id);
    await app.engine.deleteDeck(norsk.id);
    const before = await tree(app.engine);
    await update(app, "subdecks.apkg");
    expect(await tree(app.engine)).toEqual(before);
  });

  it("puts new cards of the file in the moved decks, and makes no second parent", async () => {
    const app = await imported("subdecks.apkg");
    // The same deck after a card was added to each sub-deck elsewhere.
    const elsewhere = await imported("subdecks.apkg");
    for (const path of ["Norsk::Verb", "Norsk::Substantiv"]) await elsewhere.engine.addCard((await deckAt(elsewhere.engine, path)).id, { front: `new in ${path}`, back: "x" });
    const file = await elsewhere.engine.exportApkg((await deckAt(elsewhere.engine, "Norsk")).id);

    const lang = await app.engine.createDeck("Languages");
    await app.engine.moveDeck((await deckAt(app.engine, "Norsk")).id, lang.id);
    await app.engine.moveDeck((await deckAt(app.engine, "Languages::Norsk::Verb")).id, null);
    const before = await paths(app.engine);
    const { update: counts } = await app.engine.importApkg(file, { ifHere: "update" });
    expect(counts!.added).toBe(2);
    expect(await paths(app.engine)).toEqual(before);
    expect((await app.engine.listCards((await deckAt(app.engine, "Verb")).id, "new in")).length).toBe(1);
  });

});
