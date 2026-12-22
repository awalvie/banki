import { rectMask, writeMasks } from "./occlusion";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine, flatDecks } from "./engine";
import type { Clock, Engine } from "./engine";
import { DeckNotFound } from "./export/export-apkg";
import { makeImporter } from "./import/import-apkg";
import { readApkg } from "./apkg/read-apkg";
import type { Store } from "./store";
import { daysAhead, dayStart } from "./day";

const fixtures = new URL("../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const clock: Clock = { now: () => Date.parse("2026-12-01T10:00:00Z") };

const setup = async (time: Clock = clock) => {
  const store = await memoryStore();
  const engine = await createEngine({ store, clock: time, importer: makeImporter({ store, clock: time, openFile }), backup: testBackup(store), exporter: testExporter(store, time) });
  return { store, engine };
};

/**
 * Everything a deck holds, without the ids that differ between two banki databases.
 * A review date is a whole Anki day, so the hour is not compared.
 */
const snapshot = async (store: Store) => ({
  decks: await store.all("SELECT d.name, (SELECT p.name FROM deck p WHERE p.id = d.parent_id) AS parent FROM live_deck d ORDER BY d.name"),
  notes: await store.all("SELECT guid, kind, fields, field_names, tags, json_remove(source, '$.config') AS source FROM note ORDER BY guid"),
  cards: await store.all(
    `SELECT note.guid, card.ord, card.state, card.due / 86400000 AS due_day, card.position, card.stability, card.difficulty, card.reps, card.lapses,
            card.last_review, card.suspended, card.flags, deck.name AS deck
     FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id ORDER BY note.guid, card.ord`,
  ),
  reviews: await store.all(
    `SELECT note.guid, card.ord, review.reviewed_at, review.rating, review.kind, review.duration_ms
     FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id ORDER BY review.reviewed_at, note.guid`,
  ),
  media: await store.all("SELECT name, bytes FROM media ORDER BY name"),
});

const topDeck = async (engine: Engine) => (await engine.listDecks())[0];

describe("export: a deck as an Anki package", () => {
  it.each(["basic-new.apkg", "fsrs-new.apkg", "sm2-new.apkg", "cloze.apkg", "reversed-and-typein.apkg", "media.apkg", "subdecks.apkg", "suspended.apkg", "basic-legacy.apkg", "templates.apkg", "maths.apkg"])(
    "%s: export, then import into an empty banki, gives the same data",
    async (file) => {
      const a = await setup();
      await a.engine.importApkg(bytesOf(file));
      const exported = await a.engine.exportApkg((await topDeck(a.engine)).id);

      const b = await setup();
      await b.engine.importApkg(exported);
      expect(await snapshot(b.store)).toEqual(await snapshot(a.store));
    },
  );

  it("writes the new package: meta 3, zstd collection, the deck tree with the Anki separator", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const bytes = await engine.exportApkg((await topDeck(engine)).id);
    const col = await readApkg(bytes, { openStore: openFile });
    expect(col.cards).toHaveLength(6);
    expect(col.decks.filter((d) => !d.isEmptyDefault).map((d) => [d.name, d.children.map((c) => c.name)])).toEqual([["Norsk", ["Substantiv", "Verb"]]]);
  });

  it("keeps the note type of a card banki cannot show, and the media", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("image-occlusion.apkg"));
    const col = await readApkg(await engine.exportApkg((await topDeck(engine)).id), { openStore: openFile });
    const original = await readApkg(bytesOf("image-occlusion.apkg"), { openStore: openFile });
    expect(col.noteTypes.map((t) => [t.name, t.kind, t.fields, t.templates, t.css])).toEqual(original.noteTypes.filter((t) => col.noteTypes.some((c) => c.id === t.id)).map((t) => [t.name, t.kind, t.fields, t.templates, t.css]));
    expect([...col.media.keys()]).toEqual([...original.media.keys()]);
  });

  it("converts a note type from an old file to the new form", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("basic-legacy.apkg"));
    const col = await readApkg(await engine.exportApkg((await topDeck(engine)).id), { openStore: openFile });
    const original = await readApkg(bytesOf("basic-legacy.apkg"), { openStore: openFile });
    const [type] = col.noteTypes;
    const [was] = original.noteTypes.filter((t) => t.id === type.id);
    expect(type.source.config[0]).not.toBe(0x7b);
    expect([type.name, type.fields, type.templates, type.css]).toEqual([was.name, was.fields, was.templates, was.css]);
  });

  it("a card made in banki has a plain note type", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Mine");
    await engine.addCard(deck.id, { front: "hei", back: "hello" });
    const col = await readApkg(await engine.exportApkg(deck.id), { openStore: openFile });
    expect(col.notes.map((n) => n.fields)).toEqual([["hei", "hello"]]);
    expect(col.noteTypes.map((t) => [t.name, t.fields])).toEqual([["Basic", ["Front", "Back"]]]);
    expect(col.cards.map((c) => c.state)).toEqual(["new"]);
  });

  it("a deck with imported and banki-added cards gets note types with different names", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("basic-new.apkg"));
    const deck = await topDeck(engine);
    await engine.addCard(deck.id, { front: "hei", back: "hello" });
    const col = await readApkg(await engine.exportApkg(deck.id), { openStore: openFile });
    expect(col.noteTypes.map((t) => t.name).sort()).toEqual(["Basic", "Basic+"]);
    expect(col.cards).toHaveLength(6);
  });

  it("a deck that is not there is a typed error", async () => {
    const { engine } = await setup();
    await expect(engine.exportApkg(999)).rejects.toBeInstanceOf(DeckNotFound);
  });

  /** `just verify-export` sets this: it writes one export per fixture for real Anki to read (`tests/fixtures/verify_export.py`). */
  it.runIf(process.env.EXPORT_DIR)("writes the exports for the Anki check", async () => {
    const dir = process.env.EXPORT_DIR!;
    mkdirSync(dir, { recursive: true });
    for (const file of ["basic-new.apkg", "fsrs-new.apkg", "sm2-new.apkg", "cloze.apkg", "reversed-and-typein.apkg", "image-occlusion.apkg", "media.apkg", "subdecks.apkg", "suspended.apkg", "basic-legacy.apkg", "templates.apkg", "maths.apkg", "collection.colpkg"]) {
      const { engine } = await setup();
      await engine.importApkg(bytesOf(file));
      // A banki-made card beside the imported ones, so the check also covers a deck with two note types.
      const [first] = await engine.listDecks();
      await engine.addCard(first.id, { front: "hei", back: "hello" });
      for (const deck of await engine.listDecks()) writeFileSync(`${dir}/${file.replace(/\.[a-z]+$/, "")}.${deck.name}.apkg`, await engine.exportApkg(deck.id));
    }
    await writeMoved(dir);
    await writeMade(dir);
    await writeAhead(dir);
    await writeEarly(dir);
    await writeHidden(dir);
    await writeBlanks(dir);
  });
});

/** Picture cards made in banki, for Anki to read as its own image occlusion notes. Beside the package goes what banki holds. */
async function writeHidden(dir: string) {
  const { engine } = await setup();
  const deck = await engine.createDeck("Huset");
  const picture = { name: "paste-house.png", bytes: new Uint8Array([137, 80, 78, 71, 1]) };
  const masks = [1, 2].map((n) => rectMask(n, { left: 0.1 * n, top: 0.1, width: 0.05, height: 0.05 }, true));
  await engine.addOcclusion(deck.id, { image: picture.name, masks, header: "Huset", extra: "house" }, [picture]);
  writeFileSync(`${dir}/hidden.Huset.apkg`, await engine.exportApkg(deck.id));
  writeFileSync(`${dir}/hidden.Huset.json`, JSON.stringify({ occlusions: writeMasks(masks) }));
}

/**
 * A deck tree after moves: a deck put under another, a new sub-deck, cards moved into it, and the two cards
 * of one note in two decks. Beside the package goes the deck of each card, for the check in Anki.
 */
async function writeMoved(dir: string) {
  const { engine } = await setup();
  await engine.importApkg(bytesOf("subdecks.apkg"));
  await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
  const at = async (path: string) => flatDecks(await engine.listDecks()).find((d) => d.path === path)!;
  const languages = await engine.createDeck("Languages");
  const [norsk, other] = (await engine.listDecks()).filter((d) => d.id !== languages.id);
  await engine.moveDeck(norsk.id, languages.id);
  await engine.moveDeck(other.id, languages.id);
  const fresh = await engine.createDeck("Nye", (await at("Languages::Norsk::Verb")).id);
  const verbs = await engine.cardIds((await at("Languages::Norsk::Verb")).id);
  await engine.moveCards(verbs.slice(0, 2), fresh.id);
  const linked = (await engine.listCards(other.id)).find((c) => c.linked)!;
  await engine.moveCards([linked.id], languages.id);
  const decks: [front: string, deck: string][] = [];
  for (const deck of flatDecks(await engine.listDecks())) {
    for (const card of await engine.listCards(deck.id)) if (card.deckId === deck.id) decks.push([card.front, deck.path]);
  }
  writeFileSync(`${dir}/moved.Languages.apkg`, await engine.exportApkg(languages.id));
  writeFileSync(`${dir}/moved.Languages.json`, JSON.stringify(decks));
}

/**
 * Cards made in banki: a two-way note with a picture added in the editor, and a one-way card. Beside the package
 * goes what each card shows, for the check in Anki.
 */
async function writeMade(dir: string) {
  const { engine } = await setup();
  const deck = await engine.createDeck("Norsk ord");
  const bytes = new Uint8Array(readFileSync(new URL("../../public/icon-192.png", import.meta.url)));
  const name = await engine.pictureName(bytes, "png");
  await engine.addCard(deck.id, { front: "hus", back: `house<br><img src="${name}">` }, { reversed: true, pictures: [{ name, bytes }] });
  await engine.addCard(deck.id, { front: "huske", back: "to remember" });
  const shown = (await engine.listCards(deck.id)).map((c) => [c.front, c.back]);
  writeFileSync(`${dir}/made.Norsk.apkg`, await engine.exportApkg(deck.id));
  writeFileSync(`${dir}/made.Norsk.json`, JSON.stringify({ shown, picture: name, bytes: bytes.length }));
}

/**
 * A card reviewed a day early (study ahead, ADR 0008). Beside the package goes how many days ahead banki put it,
 * for the check in Anki.
 */
async function writeAhead(dir: string) {
  // Today, in the middle of the study day: Anki counts its days from the real time.
  const now = dayStart(Date.now()) + 8 * 3_600_000;
  const { engine, store } = await setup({ now: () => now });
  const deck = await engine.createDeck("Norsk ord");
  const card = await engine.addCard(deck.id, { front: "huske", back: "to remember" });
  await store.run("UPDATE card SET state = 'review', due = ?, stability = 10, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", [now + 86_400_000, now - 9 * 86_400_000, card.id]);
  await (await engine.studyAhead(deck.id)).rate("good");
  const [{ due }] = await store.all<{ due: number }>("SELECT due FROM card WHERE id = ?", [card.id]);
  writeFileSync(`${dir}/ahead.Norsk.apkg`, await engine.exportApkg(deck.id));
  writeFileSync(`${dir}/ahead.Norsk.json`, JSON.stringify({ days: daysAhead(due, now) }));
}

/**
 * Cards due at 03:30 and at 04:00, in winter and in summer time: the study day changes at 4. Beside the package
 * goes how many days ahead banki has each one, for the check in Anki.
 */
async function writeEarly(dir: string) {
  const now = dayStart(Date.now()) + 8 * 3_600_000;
  const { engine, store } = await setup({ now: () => now });
  const deck = await engine.createDeck("Norsk ord");
  const want: [front: string, days: number][] = [];
  for (const ahead of [20, 110, 200, 290]) {
    for (const [hour, minute] of [[3, 30], [4, 0]]) {
      const date = new Date(now);
      date.setDate(date.getDate() + ahead);
      date.setHours(hour, minute, 0, 0);
      const front = `${ahead} days at ${hour}:${minute}`;
      const card = await engine.addCard(deck.id, { front, back: "x" });
      await store.run("UPDATE card SET state = 'review', due = ?, stability = 10, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", [date.getTime(), now - 86_400_000, card.id]);
      want.push([front, daysAhead(date.getTime(), now)]);
    }
  }
  writeFileSync(`${dir}/early.Norsk.apkg`, await engine.exportApkg(deck.id));
  writeFileSync(`${dir}/early.Norsk.json`, JSON.stringify(want));
}

describe("export: review rows keep their meaning", () => {
  it("a reset stays a reset and a set-due row stays a set-due row", async () => {
    const a = await setup();
    await a.engine.importApkg(bytesOf("basic-new.apkg"));
    const [{ id: card }] = await a.store.all<{ id: number }>("SELECT id FROM card LIMIT 1");
    await a.store.batch([
      { sql: "INSERT INTO review (card_id, reviewed_at, rating, kind, duration_ms) VALUES (?, 1, 0, 'reset', 0), (?, 2, 0, 'manual', 0)", params: [card, card] },
    ]);
    const file = await readApkg(await a.engine.exportApkg((await topDeck(a.engine)).id), { openStore: openFile });
    const rows = file.reviews.filter((r) => r.id === 1 || r.id === 2);
    expect(rows.map((r) => [r.kind, r.factor === 0])).toEqual([["manual", true], ["manual", false]]);

    const b = await setup();
    await b.engine.importApkg(await a.engine.exportApkg((await topDeck(a.engine)).id));
    expect(await b.store.all("SELECT kind FROM review WHERE reviewed_at IN (1, 2) ORDER BY reviewed_at")).toEqual([{ kind: "reset" }, { kind: "manual" }]);
  });
});

/** Fill-the-blank cards made in banki, for Anki to read as its own Cloze notes. */
async function writeBlanks(dir: string) {
  const { engine } = await setup();
  const deck = await engine.createDeck("Norway");
  const fields = ["{{c1::Oslo::city}} is the capital of {{c2::Norway}}, \\({{c1::a^{2} }}\\).", "Geography"];
  await engine.addCloze(deck.id, { text: fields[0], extra: fields[1] });
  writeFileSync(`${dir}/blanks.Norway.apkg`, await engine.exportApkg(deck.id));
  writeFileSync(`${dir}/blanks.Norway.json`, JSON.stringify({ fields }));
}
