import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { readApkg } from "./apkg/read-apkg";
import { createEngine, flatDecks } from "./engine";
import type { Clock, Engine } from "./engine";
import { makeImporter } from "./import/import-apkg";
import { shownText } from "./sides";

const clock: Clock = { now: () => Date.parse("2026-12-01T10:00:00Z") };

const setup = async () => {
  const store = await memoryStore();
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Norsk ord");
  return { store, engine, deck };
};

const TEXT = "{{c1::Oslo}} is the capital of {{c2::Norway::country}}.";

const made = async () => {
  const world = await setup();
  const cards = await world.engine.addCloze(world.deck.id, { text: TEXT, extra: "Geography", tags: ["by"] });
  return { ...world, cards };
};

const strip = (html: string) => html.replace(/<[^>]*>/g, "");

describe("fill-the-blank cards", () => {
  it("makes one card per blank number, shown as imported cloze cards are", async () => {
    const { cards } = await made();
    expect(cards.map((c) => [c.kind, strip(c.front), strip(c.back), c.cardsChanged, c.tags])).toEqual([
      ["cloze", "••• is the capital of Norway.", "Oslo is the capital of Norway.Geography", 2, ["by"]],
      ["cloze", "Oslo is the capital of [country].", "Oslo is the capital of Norway.Geography", 2, ["by"]],
    ]);
  });

  it("needs a blank", async () => {
    const { engine, deck, cards } = await made();
    await expect(engine.addCloze(deck.id, { text: "no blank" })).rejects.toThrow("Hide at least one word.");
    await expect(engine.editCloze(cards[0].id, { fields: [{ at: 0, value: "no blank" }] })).rejects.toThrow("Hide at least one word.");
  });

  it("keeps the progress of a blank that stays, and takes the card of one that goes, with Undo", async () => {
    const { engine, store, deck, cards } = await made();
    const run = await engine.startRun(deck.id);
    await run.rate("good");
    const before = await engine.listCards(deck.id);
    const done = await engine.editCloze(cards[0].id, { fields: [{ at: 0, value: "{{c1::Oslo}} is the {{c3::capital}} of Norway." }] });
    expect([done.added, done.removed]).toEqual([1, 1]);
    const after = await engine.listCards(deck.id);
    expect(after.map((c) => [c.id === cards[0].id, c.state])).toEqual([[true, before[0].state], [false, "new"]]);
    expect((await engine.clozeNote(cards[0].id))!.numbers).toEqual([1, 3]);
    await done.undo();
    expect(await engine.listCards(deck.id)).toEqual(before);
    expect(await store.all("SELECT COUNT(*) AS n FROM review")).toEqual([{ n: 1 }]);
  });

  it("does not bring back a card you deleted", async () => {
    const { engine, deck, cards } = await made();
    await engine.deleteCard(cards[1].id);
    await engine.editCloze(cards[0].id, { fields: [{ at: 1, value: "A note" }] });
    expect(await engine.listCards(deck.id)).toHaveLength(1);
  });

  it("puts a hint in brackets in the words of a card, as Anki does", async () => {
    const { engine, deck } = await made();
    const [, two] = await engine.listCards(deck.id);
    expect(shownText(two.front)).toBe("oslo is the capital of [country].");
  });

  it("does not count its own note as already here after a blank is removed", async () => {
    const { engine, deck, cards } = await made();
    expect(await engine.sameFront(deck.id, "{{c1::Oslo}} is the capital of Norway.", cards[0].id)).toBeNull();
  });

  it("is found by search and as already here, and find and replace changes its words", async () => {
    const { engine, deck, cards } = await made();
    expect(await engine.cardIds(deck.id, "capital")).toEqual(cards.map((c) => c.id));
    expect((await engine.sameFront(deck.id, "Oslo is the capital of Norway."))?.id).toBe(cards[0].id);
    expect((await engine.sameFront(deck.id, TEXT))?.id).toBe(cards[0].id);
    // The other card of the note you edit is not another card.
    expect(await engine.sameFront(deck.id, TEXT, cards[0].id)).toBeNull();
    const ids = cards.map((c) => c.id);
    expect(await engine.previewReplace(ids, { find: "capital", to: "city", matchCase: false })).toMatchObject({ cards: 2, locked: 0 });
    await engine.replaceText(ids, { find: "Geography", to: "Maps", matchCase: false });
    await engine.replaceText(ids, { find: "Norway", to: "Norge", matchCase: false });
    expect((await engine.clozeNote(ids[0]))!.fields.map((f) => f.value)).toEqual(["{{c1::Oslo}} is the capital of {{c2::Norge::country}}.", "Maps"]);
  });

  it("goes to CSV and print rows", async () => {
    const { engine, deck } = await made();
    expect(await engine.deckRows(deck.id)).toHaveLength(2);
  });

  it("exports to Anki's Cloze type and comes back", async () => {
    const { engine, deck } = await made();
    const bytes = await engine.exportApkg(deck.id);
    const col = await readApkg(bytes, { openStore: openFile });
    expect(col.noteTypes.map((t) => [t.name, t.kind, t.fields, t.source.originalStockKind])).toEqual([["Cloze", "cloze", ["Text", "Back Extra"], 5]]);
    expect(col.notes.map((n) => n.fields)).toEqual([[TEXT, "Geography"]]);
    const other = await setup();
    await other.engine.importApkg(bytes);
    const top = flatDecks(await other.engine.listDecks()).find((d) => d.cards > 0)!;
    const back = await other.engine.listCards(top.id);
    expect(back.map((c) => c.kind)).toEqual(["cloze", "cloze"]);
    expect((await other.engine.clozeNote(back[0].id))!.fields.map((f) => [f.name, f.cloze])).toEqual([["Text", true], ["Back Extra", false]]);
  });

  it("edits an imported note and leaves what you did not change as it was", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(new Uint8Array(readFileSync(new URL("../../tests/fixtures/apkg/cloze.apkg", import.meta.url))));
    const notes = () => store.all<{ fields: string; mod: number }>("SELECT fields, mod FROM note ORDER BY id");
    const before = await notes();
    const deck = flatDecks(await engine.listDecks()).find((d) => d.cards > 0)!;
    const [card] = await engine.listCards(deck.id);
    const note = (await engine.clozeNote(card.id))!;
    const field = note.fields.find((f) => !f.cloze) ?? note.fields[0];
    const done = await engine.editCloze(card.id, { fields: [{ at: field.at, value: `${field.value} more` }] });
    expect([done.added, done.removed]).toEqual([0, 0]);
    const after = await notes();
    const changed = after.flatMap((n, i) => (n.fields === before[i].fields ? [] : [[JSON.parse(before[i].fields), JSON.parse(n.fields)]]));
    expect(changed).toHaveLength(1);
    const [was, now] = changed[0];
    expect(now.filter((v: string, i: number) => v !== was[i])).toHaveLength(1);
  });

  it("is not a picture card", async () => {
    const { engine, deck } = await setup();
    const card = await engine.addCard(deck.id, { front: "hei", back: "hello" });
    expect(await engine.clozeNote(card.id)).toBeNull();
  });
});
