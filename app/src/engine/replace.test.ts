import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine } from "./engine";
import { makeImporter } from "./import/import-apkg";
import { replaceInField } from "./replace";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));

async function setup() {
  const store = await memoryStore();
  let now = Date.parse("2026-12-01T10:00:00Z");
  const clock = { now: () => now };
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Norsk ord");
  return { store, engine, deck, later: () => void (now += 60_000) };
}

const swap = (field: string, find: string, to: string, matchCase = false) => replaceInField(field, { find, to, matchCase });

describe("replaceInField: text only", () => {
  it.each([
    ["plain text", "a house", "house", "home", "a home"],
    ["every hit", "ja ja", "ja", "nei", "nei nei"],
    ["no tag or address", '<div class="hus">hus <img src="hus.png" alt="hus"></div>', "hus", "bil", '<div class="hus">bil <img src="hus.png" alt="hus"></div>'],
    ["no tag name", "a <br> b", "br", "x", "a <br> b"],
    ["no sound mark", "lyd [sound:lyd.mp3]", "lyd", "tone", "tone [sound:lyd.mp3]"],
    ["no cloze mark", "{{c1::c1 and c::hint c}} c", "c", "d", "{{c1::d1 and d::hint d}} d"],
    ["no formula", "x \\(x^2\\) and \\[x\\] [$]x[/$] <anki-mathjax>x</anki-mathjax> x", "x", "y", "y \\(x^2\\) and \\[x\\] [$]x[/$] <anki-mathjax>x</anki-mathjax> y"],
    ["not inside an entity", "a &amp; amp &lt;b&gt;", "amp", "volt", "a &amp; volt &lt;b&gt;"],
    ["a sign stored as an entity", "salt &amp; pepper", "salt & pepper", "a < b", "a &lt; b"],
    ["a stored space", "to&nbsp;be", "to be", "to  go", "to &nbsp;go"],
    ["a space at the start of a line", "to go", "to", " a", "&nbsp;a go"],
    ["a letter written as two signs", "a\u030arbok", "\u00e5r", "dag", "dagbok"],
    ["any capitals", "Hus og hus", "hus", "bil", "bil og bil"],
    ["a replacement is not searched again", "aaa", "a", "aa", "aaaaaa"],
    ["nothing to find", "abc", "", "x", "abc"],
  ])("%s", (_, field, find, to, out) => expect(swap(field, find, to)).toBe(out));

  it("can match capitals", () => expect(swap("Hus og hus", "hus", "bil", true)).toBe("Hus og bil"));
});

describe("find and replace in the selected cards", () => {
  it("previews, changes once, bumps mod and takes it back", async () => {
    const { engine, deck, store, later } = await setup();
    const a = await engine.addCard(deck.id, { front: "et hus", back: "a house" });
    const two = await engine.addCard(deck.id, { front: "hus", back: "house" }, { reversed: true });
    const other = await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    const ids = (await engine.cardIds(deck.id)).filter((id) => id !== other.id);
    const before = await store.all("SELECT id, fields, mod FROM note ORDER BY id");
    later();

    const plan = await engine.previewReplace(ids, { find: "house", to: "home", matchCase: false });
    expect(plan.cards).toBe(3);
    expect(plan.first).toEqual([{ cardId: a.id, side: "back", before: "a house", after: "a home" }, { cardId: two.id, side: "back", before: "house", after: "home" }]);
    expect(await store.all("SELECT id, fields, mod FROM note ORDER BY id")).toEqual(before);

    const done = await engine.replaceText(ids, { find: "house", to: "home", matchCase: false });
    expect(done.cards).toBe(3);
    expect((await engine.listCards(deck.id)).map((c) => [c.front, c.back])).toEqual([["et hus", "a home"], ["hus", "home"], ["home", "hus"], ["huske", "to remember"]]);
    const mods = await store.all<{ mod: number }>("SELECT mod FROM note ORDER BY id");
    expect(mods.map((m) => m.mod - (before[0].mod as number))).toEqual([60_000, 60_000, 0]);

    await done.undo();
    expect(await store.all("SELECT id, fields, mod FROM note ORDER BY id")).toEqual(before);
  });

  it("changes the note of a two-way card when only one of its cards is selected", async () => {
    const { engine, deck } = await setup();
    const two = await engine.addCard(deck.id, { front: "hus", back: "house" }, { reversed: true });
    const done = await engine.replaceText([two.id], { find: "hus", to: "hytte", matchCase: false });
    expect(done.cards).toBe(2);
    expect((await engine.listCards(deck.id)).map((c) => c.front)).toEqual(["hytte", "house"]);
  });

  it("leaves a side that would be empty", async () => {
    const { engine, deck } = await setup();
    const card = await engine.addCard(deck.id, { front: "hus", back: "a hus" });
    const plan = await engine.previewReplace([card.id], { find: "hus", to: "", matchCase: false });
    expect([plan.cards, plan.empty]).toEqual([1, 1]);
    await engine.replaceText([card.id], { find: "hus", to: "", matchCase: false });
    expect((await engine.getCard(card.id))!.front).toBe("hus");
  });

  it("skips the sides banki cannot edit, and counts those that hold the text", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("templates.apkg"));
    const imported = (await engine.listDecks()).at(-1)!;
    const fixed = (await engine.listCards(imported.id)).filter((c) => c.editable.front === null && c.editable.back === null);
    const ids = fixed.map((c) => c.id);
    const before = await store.all("SELECT fields FROM note ORDER BY id");
    const word = "a";
    const plan = await engine.previewReplace(ids, { find: word, to: "Z", matchCase: false });
    expect(plan.cards).toBe(0);
    expect(plan.locked).toBeGreaterThan(0);
    await engine.replaceText(ids, { find: word, to: "Z", matchCase: false });
    expect(await store.all("SELECT fields FROM note ORDER BY id")).toEqual(before);
  });

  it("changes the words of cloze cards and leaves their marks", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("cloze.apkg"));
    const ids = await engine.cardIds((await engine.listDecks()).at(-1)!.id);
    const marks = async () => (await store.all<{ fields: string }>("SELECT fields FROM note ORDER BY id")).map((n) => n.fields.match(/\{\{c[\d,]+::|\}\}|::/g));
    const before = await marks();
    const done = await engine.replaceText(ids, { find: "a", to: "Z", matchCase: false });
    expect(done.cards).toBeGreaterThan(0);
    expect(await marks()).toEqual(before);
  });

  it("Undo leaves a card that was edited since", async () => {
    const { engine, deck, later } = await setup();
    const a = await engine.addCard(deck.id, { front: "hus", back: "house" });
    later();
    const done = await engine.replaceText([a.id], { find: "house", to: "home", matchCase: false });
    later();
    await engine.editCard(a.id, { back: "a building" });
    await done.undo();
    expect((await engine.getCard(a.id))!.back).toBe("a building");
  });
});
