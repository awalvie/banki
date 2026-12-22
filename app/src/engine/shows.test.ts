import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { apkg } from "../test/apkg";
import { testApp } from "../test/app";
import { openFile, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine, flatDecks, type Engine } from "./engine";
import { SCHEDULE_COLUMNS } from "./review";
import { MIGRATIONS } from "./schema";
import { SHOWN_RULES } from "./shows";
import type { Store } from "./store";

/*
 * Cards banki cannot show stay out of the counts and out of the review (issue #25, ADR 0003).
 * Each card holds a flag; these tests go through every path that can change what a card can show.
 */
const fixtures = new URL("../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const NOW = Date.parse("2026-12-01T10:00:00Z");

/** A card banki cannot show: LaTeX that needs more than maths. */
const DRAWING = "[latex]\\begin{tikzpicture}\\end{tikzpicture}[/latex]";

/** An apkg with one note of two fields and two cards; `second` is the front template of card 2. */
const twoCards = (second: string) =>
  apkg({ cards: [{}], model: { fields: ["A", "B"], front: "{{A}}", back: "{{B}}", second: [second, "{{A}}"] }, values: ["front", "back"] });

const first = async (engine: Engine) => (await engine.listDecks())[0];
const flags = (store: Store) => store.all<{ id: number; shows: number }>("SELECT id, shows FROM card ORDER BY id");
const schedules = (store: Store) => store.all(`SELECT id, ${SCHEDULE_COLUMNS}, suspended, position FROM card ORDER BY id`);
const restart = (store: Store, clock: { now(): number }) =>
  createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });

/** `templates.apkg`: 12 cards, 3 that banki cannot show. */
const load = async () => {
  const app = await testApp(NOW);
  const result = await app.engine.importApkg(bytesOf("templates.apkg"));
  return { ...app, result };
};

const seen = async (engine: Engine, deckId: number) => {
  await engine.setNewPerDay(deckId, 100);
  const run = await engine.startRun(deckId);
  const kinds: string[] = [];
  for (let card = run.current(); card; card = run.current()) {
    kinds.push(card.kind);
    await run.rate("easy");
  }
  return kinds;
};

describe("cards banki cannot show", () => {
  it("stay out of the new count and out of the review, and stay in the deck", async () => {
    const { engine } = await load();
    const deck = await first(engine);
    expect(deck).toMatchObject({ cards: 12, cannotShow: 3, newAvailable: 9, new: 9, due: 0 });
    const kinds = await seen(engine, deck.id);
    expect(kinds).toHaveLength(9);
    expect(kinds).not.toContain("other");
    expect((await engine.listCards(deck.id)).filter((c) => c.kind === "other")).toHaveLength(3);
    expect(await engine.nextDue(deck.id)).not.toBeNull();
  });

  it("are flagged by the import itself, the same way as they are worked out later", async () => {
    const { engine, store, clock } = await load();
    const atImport = await flags(store);
    expect(atImport.every((c) => c.shows === 0 || c.shows === 1)).toBe(true);
    await store.run("UPDATE card SET shows = -1");
    await (await restart(store, clock)).listDecks();
    expect(await flags(store)).toEqual(atImport);
    expect(await first(engine)).toMatchObject({ cannotShow: 3 });
  });

  it("include a note that cannot be read: the deck list still opens", async () => {
    const { engine, store } = await load();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await store.run("UPDATE note SET fields = 'not json' WHERE id = (SELECT note_id FROM card WHERE shows = 1 LIMIT 1)");
    expect((await first(engine)).cannotShow).toBeGreaterThan(3);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it("stay out of the due count, and keep their schedule", async () => {
    const app = await testApp(NOW);
    await app.engine.importApkg(await apkg({ cards: [{ type: 2, due: 1, ivl: 5 }], model: { fields: ["A"], front: "{{A}}", back: "x", second: ["{{A}}<script></script>", "x"] } }));
    const deck = await first(app.engine);
    expect(deck).toMatchObject({ cards: 2, due: 1, cannotShow: 1 });
    const before = await schedules(app.store);
    await app.store.run("UPDATE card SET shows = -1");
    await app.engine.listDecks();
    expect(await schedules(app.store)).toEqual(before);
  });

  it("do not set the next due time", async () => {
    const app = await testApp(NOW);
    await app.engine.importApkg(await apkg({ cards: [{ type: 2, due: 400, ivl: 500 }], model: { fields: ["A"], front: "{{A}}<script></script>", back: "x" } }));
    expect(await app.engine.nextDue((await first(app.engine)).id)).toBeNull();
  });
});

describe("the flag stays right", () => {
  it("after an edit of the card, and of the card that shares its note", async () => {
    const app = await testApp(NOW);
    await app.engine.importApkg(await twoCards("{{B}}"));
    const deck = await first(app.engine);
    expect(deck).toMatchObject({ newAvailable: 2, cannotShow: 0 });
    const [card] = await app.engine.listCards(deck.id);
    await app.engine.editCard(card.id, { back: DRAWING });
    expect(await first(app.engine)).toMatchObject({ newAvailable: 0, cannotShow: 2 });
  });

  it("after any write to a note, also one the engine does not know of", async () => {
    const { engine, store } = await load();
    await store.run("UPDATE note SET fields = json_set(fields, '$[0]', ?) WHERE fields LIKE '%Norway%'", [DRAWING]);
    expect((await first(engine)).cannotShow).toBeGreaterThan(3);
  });

  it("after Undo of a delete", async () => {
    const { engine } = await load();
    const deck = await first(engine);
    const hidden = (await engine.listCards(deck.id)).find((c) => c.kind === "other")!;
    const gone = await engine.deleteCard(hidden.id);
    expect(await first(engine)).toMatchObject({ cannotShow: 2, newAvailable: 9 });
    await gone.undo();
    expect(await first(engine)).toMatchObject({ cannotShow: 3, newAvailable: 9 });
  });

  it("after a move, and after Undo of a delete of many cards", async () => {
    const { engine, store } = await load();
    const deck = await first(engine);
    const ids = (await engine.listCards(deck.id)).map((c) => c.id);
    const before = await flags(store);
    const other = await engine.createDeck("Other");
    await engine.moveCards(ids, other.id);
    expect(await flags(store)).toEqual(before);
    expect((await engine.listDecks()).find((d) => d.id === other.id)).toMatchObject({ cards: 12, cannotShow: 3, newAvailable: 9 });
    const gone = await engine.deleteCards(ids);
    await gone.undo();
    expect(await flags(store)).toEqual(before);
  });

  it("for the cards of a list, which banki made and so can all show", async () => {
    const { engine, store } = await testApp(NOW);
    await engine.addList({ deck: { name: "List" }, cards: [{ front: "hus", back: "house", tags: [] }, { front: "a circle", back: DRAWING, tags: [] }] });
    expect(await first(engine)).toMatchObject({ cards: 2, newAvailable: 2, cannotShow: 0 });
    expect((await flags(store)).map((c) => c.shows)).toEqual([1, 1]);
  });

  it("after Update it", async () => {
    const app = await testApp(NOW);
    const bytes = await twoCards("{{B}}<script></script>");
    await app.engine.importApkg(bytes);
    // As if the note here was older, and showed both cards.
    await app.store.run(`UPDATE note SET mod = 0, source = json_set(source, '$.templates[1].front', '{{B}}')`);
    expect(await first(app.engine)).toMatchObject({ newAvailable: 2 });
    await app.engine.importApkg(bytes, { ifHere: "update" });
    expect(await first(app.engine)).toMatchObject({ newAvailable: 1, cannotShow: 1 });
  });

  it("after the migration of a database from before the flag", async () => {
    const old = await oldDatabase();
    const engine = await restart(old, { now: () => NOW });
    const [deck] = await engine.listDecks();
    expect(deck).toMatchObject({ cards: 2, due: 1, cannotShow: 1 });
    expect(await old.all("SELECT state, due, stability FROM card ORDER BY id")).toEqual([{ state: "review", due: 1, stability: 3 }, { state: "review", due: 1, stability: 3 }]);
  });

  it("after a restore of a backup from before the flag, which keeps the schedule", async () => {
    const old = await oldDatabase();
    await old.run("PRAGMA application_id = 1650552427");
    const app = await testApp(NOW);
    await app.engine.restore(await old.file());
    expect(await first(app.engine)).toMatchObject({ cards: 2, due: 1, cannotShow: 1 });
    expect(await app.store.all("SELECT state, due, stability FROM card ORDER BY id")).toEqual([{ state: "review", due: 1, stability: 3 }, { state: "review", due: 1, stability: 3 }]);
  });

  it("after a restore of a backup whose flags come from other rules", async () => {
    const { engine, store } = await load();
    await store.run("UPDATE card SET shows = 1");
    const backup = await engine.backup();
    const app = await testApp(NOW);
    await app.engine.restore(backup);
    expect(await first(app.engine)).toMatchObject({ cards: 12, cannotShow: 3 });
  });

  it("when a newer banki has other rules", async () => {
    const { store, clock } = await load();
    await store.run("UPDATE card SET shows = 0");
    expect(await first(await restart(store, clock))).toMatchObject({ cannotShow: 12 });
    await store.run("UPDATE shown_rules SET rules = 'older'");
    expect(await first(await restart(store, clock))).toMatchObject({ cannotShow: 3 });
  });

  it("keeps the rules' version in step with the code that decides", () => {
    const rules = ["sides.ts", "template.ts", "cloze.ts", "maths.ts", "occlusion.ts", "occlusion-type.ts"].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")).join("\0");
    // The code that decides what a card can show has changed. Put the new value in SHOWN_RULES (shows.ts),
    // so every database works its flags out again.
    expect(SHOWN_RULES).toBe(createHash("sha256").update(rules).digest("hex").slice(0, 12));
  });
});

describe("imported decks", () => {
  it("take turns with the emoji, as they do with the covers", async () => {
    const app = await testApp(NOW);
    await app.engine.createDeck("Mine");
    await app.engine.importApkg(bytesOf("subdecks.apkg"));
    expect(flatDecks(await app.engine.listDecks()).slice(1).map((d) => d.emoji)).toEqual(["🌍", "🐹", "📚"]);
  });
});

/** A database as banki made it before the flag: one note with two review cards, one of which banki cannot show. */
async function oldDatabase() {
  const old = await openFile();
  await old.run("PRAGMA foreign_keys = ON");
  for (const step of MIGRATIONS.slice(0, 14)) {
    if (typeof step === "string") await old.run(step);
  }
  await old.run("PRAGMA user_version = 14");
  const source = JSON.stringify({ kind: "normal", originalStockKind: 0, css: "", fields: ["A"], templates: [{ front: "{{A}}", back: "x" }, { front: "{{A}}<script></script>", back: "x" }] });
  await old.run("INSERT INTO deck (id, name, emoji, cover, new_per_day, created_at) VALUES (1, 'D', '📚', 'sun', 10, 1)");
  await old.run("INSERT INTO note (id, guid, kind, fields, field_names, tags, mod, source) VALUES (1, 'g', 'other', '[\"hus\"]', '[\"A\"]', '[]', 1, ?)", [source]);
  await old.run("INSERT INTO card (id, deck_id, note_id, ord, created_at, state, due, stability) VALUES (1, 1, 1, 0, 1, 'review', 1, 3), (2, 1, 1, 1, 1, 'review', 1, 3)");
  return old;
}
