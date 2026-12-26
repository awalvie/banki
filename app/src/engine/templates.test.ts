import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apkg } from "../test/apkg";
import { testApp } from "../test/app";
import { canEdit, canShow } from "./card-kind";
import { createEngine, flatDecks, type Card, type Engine } from "./engine";
import { readApkg } from "./apkg/read-apkg";
import { openFile, testBackup, testExporter, testImporter } from "../test/memory-store";

/*
 * Front and back come from the card's own template (issue #29). `templates.apkg` is made with real Anki
 * (`build_templates` in the fixture script); the manifest holds what Anki itself renders for each card.
 */
const fixtures = new URL("../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const NOW = Date.parse("2026-12-01T10:00:00Z");

const allCards = async (engine: Engine) => (await Promise.all(flatDecks(await engine.listDecks()).map((d) => engine.listCards(d.id)))).flat();

const load = async () => {
  const app = await testApp(NOW);
  const result = await app.engine.importApkg(bytesOf("templates.apkg"));
  const [deck] = await app.engine.listDecks();
  const cards = await allCards(app.engine);
  const card = (word: string): Card => cards.find((c) => c.front.includes(word))!;
  return { ...app, result, deck, cards, card };
};

/** One card from a note type with these templates and field values, made through an import. */
const one = async (front: string, back: string, fields: Record<string, string>, over: { type?: number; ord?: number; tags?: string } = {}) => {
  const app = await testApp(NOW);
  await app.engine.importApkg(await apkg({ cards: [{}], model: { fields: Object.keys(fields), front, back, type: over.type }, values: Object.values(fields), tags: over.tags }));
  const [card] = await allCards(app.engine);
  return { ...app, card };
};

describe("lines that the deck shows small", () => {
  const css = ".card { font-size: 20px; }\n.front { font-weight: bold }\n.gender { font-size: 16px; color: gray; }";
  const front = async (template: string, style = css) => {
    const app = await testApp(NOW);
    const file = await apkg({ cards: [{}], model: { fields: ["Front", "Back", "Notes"], front: template, back: "{{Back}}", css: style }, values: ["er", "is", "verb"] });
    await app.engine.importApkg(file);
    return (await allCards(app.engine))[0].front;
  };
  const marked = '<div>er</div><div class="card-small">verb</div>';

  it("marks a line that is smaller than the word", async () => {
    expect(await front('<div class="front">{{Front}}</div>\n<div class="gender">{{Notes}}</div>')).toBe(marked);
    expect(await front('{{Front}}<br><span style="font-size: 60%">{{Notes}}</span>', "")).toBe(marked);
    expect(await front("<h1>{{Front}}</h1>{{Notes}}", "")).toBe(marked);
  });

  it("marks nothing when the lines are about as big, or all small", async () => {
    const plain = "<div>er</div><div>verb</div>";
    expect(await front("{{Front}}<br>{{Notes}}")).toBe(plain);
    expect(await front('<div class="gender">{{Front}}<br>{{Notes}}</div>')).toBe(plain);
    expect(await front('<div class="gender"></div>{{Front}}<br>{{Notes}}')).toBe(plain);
  });
});

describe("sides from the template", () => {
  it("puts the field the front template names on the front", async () => {
    const { card } = await load();
    expect(card("dog")).toMatchObject({ front: "dog", back: "hund", kind: "basic", editable: { front: "dog", back: "hund" } });
  });

  it("finds the fields of a Basic type with an added Id field, and loses none", async () => {
    const { card } = await load();
    expect(card("katt")).toMatchObject({ front: "katt", back: "<div>cat</div><div>En katt sover</div>", editable: { front: "katt", back: null } });
  });

  it("applies furigana, kanji, kana and text, and keeps a hint for the answer", async () => {
    const { card } = await load();
    const filters = card("日本語");
    expect(filters.front).toBe("日本語 を話す");
    expect(filters.back).toBe(
      "<div><ruby><rb>日本語</rb><rt>にほんご</rt></ruby> を<ruby><rb>話</rb><rt>はな</rt></ruby>す</div><div>にほんご をはなす</div><div>to speak Japanese</div><div>no note</div><div>a language</div>",
    );
    expect(canEdit(filters)).toBe(false);
  });

  it("shows a type-in card with the answer on the back only", async () => {
    const { card } = await load();
    expect(card("typed")).toMatchObject({ front: "to remember (typed)", back: "huske", editable: { front: "to remember (typed)", back: "huske" } });
  });

  it("keeps a header field of a cloze type on the front and the back", async () => {
    const { card } = await load();
    const cloze = card("Verb");
    expect(cloze.kind).toBe("cloze");
    expect(cloze.front).toBe('<div>Verb</div><div>Jeg <span class="cloze cloze-blank" role="img" aria-label="blank">•••</span> en bok.</div>');
    expect(cloze.back).toBe('<div>Verb</div><div>Jeg <span class="cloze">leser</span> en bok.</div><div class="cloze-extra">to read</div>');
  });

  it("cannot show scripts, a LaTeX document or a blank front, and keeps their text", async () => {
    const { cards, result } = await load();
    const hidden = cards.filter((c) => !canShow(c));
    expect(hidden.map((c) => c.front).sort()).toEqual(["bil", "pi", "skrift"]);
    expect(hidden.every((c) => c.kind === "other" && c.back === "" && !canEdit(c))).toBe(true);
    expect(result.decks[0]).toMatchObject({ cards: 12, cannotShow: 3 });
  });

  it.each([
    ["a filter banki does not have", "{{edit:A}}", "{{B}}"],
    ["text to speech", "{{A}}{{tts en_US:A}}", "{{B}}"],
    ["cloze-only", "{{cloze-only:A}}", "{{B}}"],
    ["an unknown type-in option", "{{A}}", "{{type:text:B}}"],
    ["a field that is not there", "{{A}}{{Gone}}", "{{B}}"],
    ["a conditional on a field that is not there", "{{A}}{{#Gone}}x{{/Gone}}", "{{B}}"],
    ["a conditional that is not closed", "{{#A}}{{A}}", "{{B}}"],
    ["a field as the address of a picture", '{{A}}<img src="{{B}}">', "{{B}}"],
    ["a field as the name of a sound", "{{A}}", "[sound:{{B}}]"],
    ["a script on the back", "{{A}}", "{{B}}<SCRIPT src=x></SCRIPT>"],
    ["only a type-in box on the front", "{{type:B}}", "{{B}}"],
  ])("cannot show a template with %s", async (_, front, back) => {
    const { card } = await one(front, back, { A: "a", B: "b" });
    expect(card).toMatchObject({ kind: "other", front: "a", back: "" });
  });

  it("shows maths that the template puts around a field", async () => {
    const { card } = await one(String.raw`\({{A}}\)`, "{{B}}", { A: "a", B: "b" });
    expect(card).toMatchObject({ kind: "basic", front: String.raw`\(a\)`, back: "b" });
  });

  it("shows the Anki element in a template as its marks", async () => {
    const { card } = await one('<anki-mathjax block="true">{{A}}</anki-mathjax>', "{{B}}", { A: "a", B: "b" });
    expect(card.front).toBe(String.raw`\[a\]`);
  });

  it("follows conditionals, also on tags, and leaves comments out", async () => {
    const front = "{{A}}<!-- {{B}} -->{{^Empty}} {{C}}{{/Empty}}{{#Empty}}{{B}}{{/Empty}}{{#Tags}}{{D}}{{/Tags}}";
    const { card } = await one(front, "{{B}}", { A: "a", B: "b", C: "c", D: "d", Empty: "<br> <div></div>" }, { tags: " verb " });
    expect(card.front).toBe("a cd");
  });

  it("puts no template markup in a side, and leaves out fields in attributes and styles", async () => {
    const front = '<div onclick="x()" class="{{B}}"><a href="https://example.com/?q={{text:A}}">look up</a><style>.x { color: {{B}} }</style><img src="logo.png">{{A}}</div>';
    const { card } = await one(front, "{{FrontSide}}<hr>{{C}}", { A: "a", B: "b", C: "c" });
    expect(card).toMatchObject({ front: "look upa", back: "c" });
  });

  it("reads the old <% %> form", async () => {
    const { card } = await one("{{=<% %>=}}<%B%>", "{{=<% %>=}}<%A%>", { A: "a", B: "b" });
    expect(card).toMatchObject({ front: "b", back: "a" });
  });

  it("shows the back without saying the front again", async () => {
    const { card } = await one("{{A}}", "{{A}}<hr id=answer>{{B}}", { A: "a", B: "a" });
    expect(card).toMatchObject({ front: "a", back: "a", editable: { front: "a", back: "a" } });
  });

  it("lets you fill an empty back", async () => {
    const { card, engine } = await one("{{A}}", "{{B}}", { A: "a", B: "" });
    expect(card).toMatchObject({ back: "", editable: { front: "a", back: "" } });
    expect(await engine.editCard(card.id, { back: "new" })).toMatchObject({ front: "a", back: "new" });
  });
});

const COUNTRY = { Country: "Norway", Capital: "Oslo" };
const answerAfter = "{{FrontSide}}<hr id=answer>";

describe("the words of the template", () => {
  it("asks a different thing for each card of one country", async () => {
    const { cards } = await load();
    expect(cards.filter((c) => c.front.includes("Norway")).map((c) => [c.front, c.back])).toEqual([
      ["Capital of Norway?", "Oslo"],
      ["<div>Geography</div><div>Flag of Norway?</div>", "red, white and blue"],
    ]);
  });

  it("starts a line at a block tag or br, and keeps inline tags on the line", async () => {
    const { card } = await one("<h2>Geography</h2><div>Capital of <b>{{Country}}</b>?<br>Say it.</div>", "{{Capital}}", COUNTRY);
    expect(card.front).toBe("<div>Geography</div><div>Capital of Norway?</div><div>Say it.</div>");
  });

  it("keeps one field with no words exactly as it is", async () => {
    const { card } = await one('<div class="big">\n  {{A}}\n</div>', "{{B}}", { A: " <i>a</i> ", B: "b" });
    expect(card.front).toBe(" <i>a</i> ");
  });

  it("shows the words as text, never as markup", async () => {
    const front = '<style>.x { a: 1 }</style><!-- secret --><title>page</title><span onclick="go()" data-x="attr">a &lt;b&gt; & 1 < 2 [sound:ding.mp3]</span> {{A}}';
    const { card } = await one(front, "{{B}}", { A: "a", B: "b" });
    expect(card.front).toBe("a &lt;b&gt; &amp; 1 &lt; 2 a");
  });

  it("leaves out the words of a conditional that is off", async () => {
    const { card } = await one("{{#B}}Only with b: {{B}}{{/B}}{{^B}}No b for{{/B}} {{A}}", "{{A}}", { A: "a", B: "" });
    expect(card.front).toBe("No b for a");
  });

  it.each([
    ["a hint on its own line", "{{A}}<br>Hint: {{hint:H}}", "<div>Hint: h</div>"],
    ["a hint after the field", "{{A}} (clue: {{hint:H}})", "<div>(clue: h)</div>"],
  ])("takes the words of %s off the front with it, and brings them to the back", async (_, front, hint) => {
    const { card } = await one(front, `${answerAfter}{{B}}`, { A: "a", B: "b", H: "h" });
    expect(card.front).toBe("a");
    expect(card.back).toBe(`<div>b</div>${hint}`);
  });

  it.each([
    ["an empty hint", "{{A}}<br>Hint: {{hint:H}}"],
    ["a type box", "{{A}}<br>Type it here: {{type:B}}"],
    ["a special field", "{{A}}<br>Deck: {{Deck}}"],
  ])("does not leave a label for %s alone", async (_, front) => {
    const { card } = await one(front, "{{B}}", { A: "a", B: "b", H: "" });
    expect(card.front).toBe("a");
  });

  it.each([
    ["{{FrontSide}}", `${answerAfter}{{Capital}}`],
    ["the same line again", "Capital of {{Country}}?<hr>{{Capital}}"],
    ["the bare field again", "{{Country}}<hr>{{Capital}}"],
  ])("does not say the front again on the back with %s", async (_, back) => {
    const { card } = await one("Capital of {{Country}}?", back, COUNTRY);
    expect(card).toMatchObject({ front: "Capital of Norway?", back: "Oslo" });
  });

  it("keeps a whole sentence on the back, also with a field of the front", async () => {
    const { card } = await one("Capital of {{Country}}?", "The capital of {{Country}} is {{Capital}}.", COUNTRY);
    expect(card).toMatchObject({ back: "The capital of Norway is Oslo.", editable: { front: "Norway", back: null } });
  });

  it("edits the field, not the side with its words", async () => {
    const { card, engine, store } = await one("Capital of {{Country}}?", `${answerAfter}It is {{Capital}}.`, COUNTRY);
    expect(card).toMatchObject({ back: "It is Oslo.", editable: { front: "Norway", back: "Oslo" } });
    expect(await engine.editCard(card.id, { front: "Sweden" })).toMatchObject({ front: "Capital of Sweden?" });
    expect((await store.all<{ fields: string }>("SELECT fields FROM note"))[0].fields).toBe('["Sweden","Oslo"]');
  });

  it("is found by search", async () => {
    const { deck, engine } = await load();
    expect((await engine.listCards(deck.id, "flag of")).map((c) => c.front)).toEqual(["<div>Geography</div><div>Flag of Norway?</div>"]);
  });
});

describe("how many cards an edit changes", () => {
  it.each([2, 3])("counts %i cards of a note that show the field", async (count) => {
    const [front, back] = ["{{A}}", "{{B}}"];
    const app = await testApp(NOW);
    const more = Array.from({ length: count - 1 }, () => [back, front] as [string, string]);
    await app.engine.importApkg(await apkg({ cards: [{}], model: { fields: ["A", "B"], front, back, more }, values: ["a", "b"] }));
    expect((await allCards(app.engine)).map((c) => [c.linked, c.cardsChanged])).toEqual(Array(count).fill([true, count]));
  });
});

describe("files that a template names from a field", () => {
  const model = { fields: ["Q", "Image", "Clip", "Code"], front: '{{Q}}<img src="{{Image}}">[sound:{{Clip}}]<img src="flag-{{text:Code}}.png?v=2">', back: "{{Q}}" };
  const files = ["kart.png", "ding.mp3", "flag-no.png", "unused.png"];
  const make = async () => {
    const app = await testApp(NOW);
    const media = Object.fromEntries(files.map((name) => [name, new TextEncoder().encode(name)]));
    await app.engine.importApkg(await apkg({ cards: [{}], model, values: ["q", "kart.png", "ding.mp3", "<b>no</b>"], media }));
    return app;
  };

  it("stay when unused files are cleaned up", async () => {
    const { store, clock, engine } = await make();
    const deck = (await engine.listDecks())[0];
    const other = await engine.addCard(deck.id, { front: "x", back: "y" });
    await engine.deleteCard(other.id);
    await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store, clock) });
    expect((await store.all<{ name: string }>("SELECT name FROM media ORDER BY name")).map((r) => r.name)).toEqual(["ding.mp3", "flag-no.png", "kart.png"]);
  });

  it("go into an export", async () => {
    const { engine } = await make();
    const col = await readApkg(await engine.exportApkg((await engine.listDecks())[0].id), { openStore: openFile });
    expect([...col.media.keys()].sort()).toEqual(["ding.mp3", "flag-no.png", "kart.png"]);
  });
});

describe("edit, linked and search follow the template", () => {
  it("edits the field the side shows", async () => {
    const { card, engine, store } = await load();
    await engine.editCard(card("dog").id, { front: "hound" });
    const [row] = await store.all<{ fields: string }>("SELECT fields FROM note WHERE fields LIKE '%hund%'");
    expect(JSON.parse(row.fields)).toEqual(["hund", "hound"]);
  });

  it("refuses a side made of two fields, and edits the other", async () => {
    const { card, engine } = await load();
    await expect(engine.editCard(card("katt").id, { back: "x" })).rejects.toThrow(/cannot edit the back/);
    expect(await engine.editCard(card("katt").id, { front: "pus" })).toMatchObject({ front: "pus", back: "<div>cat</div><div>En katt sover</div>" });
  });

  it("says that two cards are linked only when they show a field in common", async () => {
    const { card, cards } = await load();
    expect(card("bil").linked).toBe(true);
    expect(cards.filter((c) => c.linked).length).toBeGreaterThan(0);
    const app = await testApp(NOW);
    await app.engine.importApkg(await apkg({ cards: [{}], model: { fields: ["A", "B", "C", "D"], front: "{{A}}", back: "{{B}}", second: ["{{C}}", "{{D}}"] }, values: ["a", "b", "c", "d"] }));
    expect((await allCards(app.engine)).map((c) => [c.front, c.linked])).toEqual([["a", false], ["c", false]]);
  });

  it("searches the text the card shows", async () => {
    const { deck, engine } = await load();
    const found = async (query: string) => (await engine.listCards(deck.id, query)).map((c) => c.front);
    expect(await found("sover")).toEqual(["katt"]);
    expect(await found("0001")).toEqual([]);
    expect(await found("speak japanese")).toEqual(["日本語 を話す"]);
    expect(await found("leser")).toEqual([expect.stringContaining("Verb")]);
    expect(await found("document.title")).toEqual([]);
    expect(await engine.countCards(deck.id, "sover")).toBe(1);
    expect(await engine.listCards(deck.id, "o", { limit: 2 })).toHaveLength(2);
  });
});

describe("search after a change", () => {
  it("finds the new text of an edited card, and a card that Undo brings back", async () => {
    const { card, deck, engine } = await load();
    expect(await engine.countCards(deck.id, "hound")).toBe(0);
    const edited = await engine.editCard(card("dog").id, { front: "hound" });
    expect(await engine.countCards(deck.id, "hound")).toBe(1);
    const deleted = await engine.deleteCard(edited.id);
    expect(await engine.countCards(deck.id, "hound")).toBe(0);
    await deleted.undo();
    expect((await engine.listCards(deck.id, "hound")).map((c) => c.id)).toEqual([edited.id]);
  });
});

describe("decks that are already in banki", () => {
  it("get the right sides from the kept note type", async () => {
    const { card, store, engine } = await load();
    // As an older banki stored them: the kind of the note type, and no other trace of the templates.
    await store.run("UPDATE note SET kind = 'other' WHERE fields LIKE '%hund%'");
    expect(await engine.getCard(card("dog").id)).toMatchObject({ front: "dog", back: "hund", kind: "basic" });
  });

  it("export gives back the same fields and templates", async () => {
    const { deck, engine } = await load();
    const [ours, theirs] = await Promise.all([engine.exportApkg(deck.id), bytesOf("templates.apkg")].map(async (bytes) => readApkg(await bytes, { openStore: openFile })));
    const types = (col: typeof ours) => col.noteTypes.map((t) => ({ id: t.id, fields: t.fields, templates: t.templates, css: t.css })).sort((a, b) => a.id - b.id);
    const used = new Set(types(ours).map((t) => t.id));
    expect(types(ours)).toEqual(types(theirs).filter((t) => used.has(t.id)));
    expect(ours.notes.map((n) => n.fields).sort()).toEqual(theirs.notes.map((n) => n.fields).sort());
  });
});
