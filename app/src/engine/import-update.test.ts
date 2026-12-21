/** Import and "Update it" never lose or mix up cards. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine, flatDecks, type DeckNode, type Engine } from "./engine";
import { makeImporter } from "./import/import-apkg";

const fixtures = new URL("../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** The moment the fixtures were exported. */
const EXPORTED = Date.parse("2026-12-01T10:00:00Z");

const setup = async () => {
  const clock = { time: EXPORTED, now: () => clock.time };
  const store = await memoryStore();
  /** Start banki on the same data, as after a reload. It drops the decks whose Undo time is over. */
  const boot = () => createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  return { store, clock, boot, engine: await boot() };
};
type App = Awaited<ReturnType<typeof setup>>;

/** Each top deck and sub-deck with its number of cards, sub-decks counted in the parent. */
const tree = async (engine: Engine) => flatDecks(await engine.listDecks()).map((d) => [d.name, d.cards] as const).sort((a, b) => a[0].localeCompare(b[0]));
const deckNamed = async (engine: Engine, name: string): Promise<DeckNode> => flatDecks(await engine.listDecks()).find((d) => d.name === name)!;
const fronts = async (engine: Engine) =>
  (await Promise.all((await engine.listDecks()).map((d) => engine.listCards(d.id)))).flat().map((c) => c.front).sort();
/** The schedule of the card with this front. */
const sched = async ({ store }: App, front: string) =>
  (await store.all<{ state: string; due: number | null; reps: number; last_review: number | null }>(
    "SELECT card.state, card.due, card.reps, card.last_review FROM card JOIN note ON note.id = card.note_id WHERE json_extract(note.fields, '$[0]') = ?",
    [front],
  ))[0];
const rateAll = async (engine: Engine, deckId: number) => {
  const run = await engine.startRun(deckId);
  while (run.current()) await run.rate("easy");
};
const reviewCount = async ({ store }: App) => (await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review"))[0].n;

describe("a deleted deck is not 'already here'", () => {
  const deleted = async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("basic-new.apkg"));
    const deck = await deckNamed(app.engine, "Norsk ord");
    await rateAll(app.engine, deck.id);
    await app.engine.deleteDeck(deck.id);
    return { ...app, deck, rated: await reviewCount(app) };
  };

  it("the same file imports again, with no question", async () => {
    const { engine } = await deleted();
    await engine.importApkg(bytesOf("basic-new.apkg"));
    expect(await tree(engine)).toEqual([["Norsk ord", 5]]);
  });

  it("Update it brings the cards, and they stay when the deleted deck goes for good", async () => {
    const { engine, clock, boot } = await deleted();
    const { update } = await engine.importApkg(bytesOf("basic-new.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 5, kept: 0, skipped: 0 });
    expect(await tree(engine)).toEqual([["Norsk ord", 5]]);
    clock.time += 2 * HOUR;
    expect(await tree(await boot())).toEqual([["Norsk ord", 5]]);
  });

  it("Undo after the import gives both decks, each with its own cards and reviews", async () => {
    const app = await deleted();
    const { engine, deck, rated, clock, boot } = app;
    await engine.importApkg(bytesOf("basic-new.apkg"));
    const fresh = (await reviewCount(app)) - rated;
    await engine.undeleteDeck(deck.id);
    expect(await tree(engine)).toEqual([["Norsk ord", 5], ["Norsk ord (2)", 5]]);
    // The old deck is the one that was renamed, and it still has banki's reviews.
    expect((await deckNamed(engine, "Norsk ord (2)")).id).toBe(deck.id);
    expect(await reviewCount(app)).toBe(rated + fresh);
    expect(rated).toBeGreaterThan(fresh);
    // Update it then finds the new deck and adds nothing.
    const { update } = await engine.importApkg(bytesOf("basic-new.apkg"), { ifHere: "update" });
    expect(update!.added).toBe(0);
    clock.time += 2 * HOUR;
    expect(await tree(await boot())).toEqual([["Norsk ord", 5], ["Norsk ord (2)", 5]]);
  });

  it("only a sub-deck was deleted: Update it makes it again, and Undo keeps both", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const verb = await deckNamed(engine, "Verb");
    await engine.deleteDeck(verb.id);
    await expect(engine.importApkg(bytesOf("subdecks.apkg"))).rejects.toThrow(expect.objectContaining({ name: "AlreadyHere" }));
    const { update } = await engine.importApkg(bytesOf("subdecks.apkg"), { ifHere: "update" });
    expect(update).toMatchObject({ added: 3, skipped: 0 });
    expect(await tree(engine)).toEqual([["Norsk", 6], ["Substantiv", 3], ["Verb", 3]]);

    await engine.undeleteDeck(verb.id);
    expect(await tree(engine)).toEqual([["Norsk", 9], ["Substantiv", 3], ["Verb", 3], ["Verb (2)", 3]]);
    // Two sub-decks with one name would break an export.
    const other = await setup();
    await other.engine.importApkg(await engine.exportApkg((await deckNamed(engine, "Norsk")).id));
    expect(await tree(other.engine)).toEqual(await tree(engine));
  });

  it("a deleted deck with sub-decks: only the top one gets (2)", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const [norsk] = await engine.listDecks();
    await engine.deleteDeck(norsk.id);
    await engine.importApkg(bytesOf("subdecks.apkg"));
    await engine.undeleteDeck(norsk.id);
    const names = (await engine.listDecks()).map((d) => [d.name, d.children.map((c) => c.name).sort()]);
    expect(names.sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([["Norsk", ["Substantiv", "Verb"]], ["Norsk (2)", ["Substantiv", "Verb"]]]);
  });

  it("a note with one card in a deleted deck: each deck gets its own card", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const deck = (await engine.listDecks())[0];
    // The user's own move: the second card of "huske" is in another deck.
    const other = await engine.createDeck("Other");
    await store.run("UPDATE card SET deck_id = ? WHERE ord = 1 AND note_id = (SELECT id FROM note WHERE json_extract(fields, '$[0]') = 'huske')", [other.id]);
    await engine.deleteDeck(other.id);
    const { update } = await engine.importApkg(bytesOf("reversed-and-typein.apkg"), { ifHere: "update" });
    expect(update!.added).toBe(1);
    expect((await deckNamed(engine, deck.name)).cards).toBe(6);
    await engine.undeleteDeck(other.id);
    expect((await deckNamed(engine, "Other")).cards).toBe(1);
    expect((await deckNamed(engine, deck.name)).cards).toBe(6);
  });
});

describe("Undo of a deleted card after the file was imported again", () => {
  it.each(["huske", "å glede seg til"])("one-card note '%s': both copies stay", async (front) => {
    const app = await setup();
    const { engine } = app;
    await engine.importApkg(bytesOf("basic-new.apkg"));
    const deck = (await engine.listDecks())[0];
    const card = (await engine.listCards(deck.id)).find((c) => c.front === front)!;
    const reviews = await reviewCount(app);
    const gone = await engine.deleteCard(card.id);
    const lost = reviews - (await reviewCount(app));
    await engine.importApkg(bytesOf("basic-new.apkg"), { ifHere: "update" });
    const back = await gone.undo();
    expect(back.front).toBe(front);
    expect((await fronts(engine)).filter((f) => f === front)).toHaveLength(2);
    expect(await fronts(engine)).toHaveLength(6);
    expect(await reviewCount(app)).toBe(reviews + lost);
  });

  it.each([0, 1])("card %i of a two-way note: the deleted card comes back", async (at) => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const deck = (await engine.listDecks())[0];
    const card = (await engine.listCards(deck.id)).filter((c) => c.linked)[at];
    const gone = await engine.deleteCard(card.id);
    await engine.importApkg(bytesOf("reversed-and-typein.apkg"), { ifHere: "update" });
    const back = await gone.undo();
    expect(back.front).toBe(card.front);
    expect(await engine.countCards(deck.id)).toBe(7);
  });

  it("a new card took the id of the deleted one", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("x");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    const gone = await engine.deleteCard(card.id);
    await engine.addCard(deck.id, { front: "c", back: "d" });
    await gone.undo();
    expect((await engine.listCards(deck.id)).map((c) => c.front).sort()).toEqual(["a", "c"]);
  });
});

describe("Update it: the newer review wins", () => {
  /** v1, then banki reviews every card that is due, at `at`, then v2: v1 with a move, a reset and a new due date. */
  const reviewedThenUpdated = async (at: number) => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("resched-v1.apkg"));
    app.clock.time = at;
    await rateAll(app.engine, (await app.engine.listDecks())[0].id);
    const mine = {
      glede: await sched(app, "å glede seg til"),
      kanskje: await sched(app, "kanskje"),
      selv: await sched(app, "selvfølgelig"),
    };
    app.clock.time = Math.max(at, EXPORTED);
    await app.engine.importApkg(bytesOf("resched-v2.apkg"), { ifHere: "update" });
    return { ...app, mine };
  };

  it("a move in Anki does not undo banki's review", async () => {
    const app = await reviewedThenUpdated(EXPORTED - 3 * DAY);
    expect(await sched(app, "å glede seg til")).toEqual(app.mine.glede);
    expect(await tree(app.engine)).toEqual([["Norsk ord", 5]]);
  });

  it("a reset and a new due date made in Anki after banki's review come in", async () => {
    const app = await reviewedThenUpdated(EXPORTED - 3 * DAY);
    expect(await sched(app, "kanskje")).toMatchObject({ state: "new", due: null });
    expect(Math.round(((await sched(app, "selvfølgelig")).due! - EXPORTED) / DAY)).toBe(30);
  });

  it("a banki review after the reset and the new due date stays", async () => {
    const app = await reviewedThenUpdated(EXPORTED + DAY);
    expect(await sched(app, "kanskje")).toEqual(app.mine.kanskje);
    expect(await sched(app, "selvfølgelig")).toEqual(app.mine.selv);
  });

  it("a file exported without scheduling keeps the progress", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("basic-new.apkg"));
    const mine = await sched(app, "huske");
    await app.engine.importApkg(bytesOf("basic-no-scheduling.apkg"), { ifHere: "update" });
    expect(await sched(app, "huske")).toEqual(mine);
  });

  it("an older export does not take a reset back", async () => {
    const app = await setup();
    await app.engine.importApkg(bytesOf("resched-v1.apkg"));
    await app.engine.importApkg(bytesOf("resched-v2.apkg"), { ifHere: "update" });
    const { update } = await app.engine.importApkg(bytesOf("resched-v1.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 0, kept: 5, skipped: 0 });
    expect(await sched(app, "kanskje")).toMatchObject({ state: "new" });
  });
});

describe("Update it: new cards go to the right deck", () => {
  it("a new Anki deck with a moved card gets its own deck", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("moved-v1.apkg"));
    const { update } = await engine.importApkg(bytesOf("moved-v2.apkg"), { ifHere: "update" });
    expect(update).toMatchObject({ added: 2 });
    // The moved card stays where it is; the two new ones are in the new deck.
    expect(await tree(engine)).toEqual([["Adjektiv", 2], ["Verb", 3]]);
  });

  it("a deck the user renamed is found by where its cards are", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("moved-v1.apkg"));
    await engine.renameDeck((await engine.listDecks())[0].id, "Verbs");
    await engine.importApkg(bytesOf("moved-v2.apkg"), { ifHere: "update" });
    expect(await tree(engine)).toEqual([["Adjektiv", 2], ["Verbs", 3]]);
  });
});

describe("two notes with one guid in a file", () => {
  it("both come in, and Update it finds both again", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("same-guid.apkg"));
    expect(await fronts(engine)).toEqual(["å lese", "å spise"]);
    const { update } = await engine.importApkg(bytesOf("same-guid.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 0, kept: 2, skipped: 0 });
    expect(await fronts(engine)).toEqual(["å lese", "å spise"]);
  });
});

describe("Update it: progress", () => {
  it("reports every thousand cards seen", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("x");
    for (let i = 0; i < 2500; i++) await engine.addCard(deck.id, { front: `f${i}`, back: "b" });
    const file = await engine.exportApkg(deck.id);
    const seen: [number, number][] = [];
    await engine.importApkg(file, { ifHere: "update", onProgress: (p) => void (p.step === "planning" && seen.push([p.done, p.total])) });
    expect(seen).toEqual([[1000, 2500], [2000, 2500]]);
  }, 30_000);
});
