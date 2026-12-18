import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";
import type { Clock } from "./engine";
import type { Store } from "./store";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const HOUR = 3_600_000;

const setup = async () => {
  const store = await memoryStore();
  let now = Date.UTC(2026, 11, 18, 9, 0, 0);
  const clock: Clock = { now: () => now };
  const start = () => createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  return { store, start, engine: await start(), later: (ms: number) => (now += ms) };
};

/** Import media.apkg and give back its cards, front text first. */
const importMedia = async (engine: Awaited<ReturnType<typeof setup>>["engine"]) => {
  const { decks } = await engine.importApkg(bytesOf("media.apkg"));
  return { deckId: decks[0].id, cards: await engine.listCards(decks[0].id) };
};

describe("reading media", () => {
  it("gives the bytes and the type of the files a card names", async () => {
    const { engine } = await setup();
    const { cards } = await importMedia(engine);
    const text = cards.map((c) => c.front + c.back).join(" ");
    const image = /<img src="([^"]+)">/.exec(text)?.[1];
    const sound = /\[sound:([^\]]+)\]/.exec(text)?.[1];
    expect(sound).toBe("huske.wav");
    const found = await engine.media([image!, sound!]);
    expect(found.get(sound!)).toMatchObject({ type: "audio/wav" });
    expect(found.get(sound!)!.bytes.length).toBeGreaterThan(40);
    expect(found.get(image!)).toMatchObject({ type: "image/png" });
    expect([...found.get(image!)!.bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });

  it("leaves out a name that is not stored", async () => {
    const { engine } = await setup();
    await importMedia(engine);
    expect((await engine.media(["mangler.png"])).size).toBe(0);
    expect((await engine.media([])).size).toBe(0);
  });
});

describe("keeping media", () => {
  it("keeps the files of a card that was deleted and put back, after a restart", async () => {
    const { engine, start, store } = await setup();
    const { cards } = await importMedia(engine);
    const card = cards.find((c) => c.front.includes("<img"))!;
    await (await engine.deleteCard(card.id)).undo();
    await start();
    expect((await store.all<{ name: string }>("SELECT name FROM media ORDER BY name")).map((r) => r.name)).toEqual(["hus.png", "huske.wav"]);
  });

  it("removes the files of a card deleted for good, at the next start", async () => {
    const { engine, start, store } = await setup();
    const { cards } = await importMedia(engine);
    await engine.deleteCard(cards.find((c) => c.front.includes("<img"))!.id);
    await start();
    expect((await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name)).toEqual(["huske.wav"]);
  });

  it("keeps the files of a deleted deck while Undo still works", async () => {
    const { engine, start, store, later } = await setup();
    const { deckId } = await importMedia(engine);
    await engine.deleteDeck(deckId);
    later(HOUR - 1);
    await start();
    expect(await store.all("SELECT name FROM media")).toHaveLength(2);
  });

  it("removes the files of a deck that is gone for good", async () => {
    const { engine, start, store, later } = await setup();
    const { deckId } = await importMedia(engine);
    await engine.deleteDeck(deckId);
    later(HOUR + 1);
    await start();
    expect(await store.all("SELECT name FROM media")).toEqual([]);
  });

  it("keeps a file that a card in another deck still names", async () => {
    const { engine, start, store, later } = await setup();
    const first = await importMedia(engine);
    const other = await engine.createDeck("Lyd");
    await engine.addCard(other.id, { front: "hus", back: "[sound:huske.wav]" });
    await engine.deleteDeck(first.deckId);
    later(HOUR + 1);
    await start();
    expect((await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name)).toEqual(["huske.wav"]);
  });

  it("removes nothing when no deck went for good", async () => {
    const { engine, start, store, later } = await setup();
    await importMedia(engine);
    later(HOUR + 1);
    await start();
    expect(await store.all("SELECT name FROM media")).toHaveLength(2);
  });
});

describe("matching names", () => {
  const put = (store: Awaited<ReturnType<typeof setup>>["store"], name: string) =>
    store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", [name, new Uint8Array([1])]);

  /** Delete a card, as a user would, so the next start checks media. */
  const deleteOne = async (engine: Awaited<ReturnType<typeof setup>>["engine"], deckId: number) => {
    const card = await engine.addCard(deckId, { front: "tmp", back: "tmp" });
    await engine.deleteCard(card.id);
  };

  it.each([
    ["a percent-encoded name", "caf%C3%A9.png", "caf\u00e9.png"],
    ["a name in NFD", "cafe\u0301.png", "caf\u00e9.png"],
    ["a name with a space", "my%20cat.png", "my cat.png"],
    ["a name with spaces around it", " my cat.png ", "my cat.png"],
  ])("keeps a file that a note names with %s", async (_label, written, stored) => {
    const { engine, start, store } = await setup();
    await put(store, stored);
    await put(store, "other.png");
    const deck = await engine.createDeck("Test");
    await engine.addCard(deck.id, { front: `<img src="${written}">`, back: "x" });
    await deleteOne(engine, deck.id);
    await start();
    expect((await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name)).toEqual([stored]);
  });

  it("keeps files named by images and sounds in the same note", async () => {
    const { engine, start, store } = await setup();
    for (const name of ["a.png", "b.mp3", "c.png"]) await put(store, name);
    const deck = await engine.createDeck("Test");
    await engine.addCard(deck.id, { front: '<img src="a.png"> [sound:b.mp3]', back: "x" });
    await deleteOne(engine, deck.id);
    await start();
    expect((await store.all<{ name: string }>("SELECT name FROM media ORDER BY name")).map((r) => r.name)).toEqual(["a.png", "b.mp3"]);
  });

  it("serves svg as a download, not as an image", async () => {
    const { engine, store } = await setup();
    await put(store, "pic.svg");
    expect((await engine.media(["pic.svg"])).get("pic.svg")?.type).toBe("application/octet-stream");
  });
});

describe("when cleanup runs", () => {
  /** A store that keeps every statement it is given. */
  const spy = (store: Store) => {
    const seen: string[] = [];
    const wrapped: Store = {
      run: (sql, params) => (seen.push(sql), store.run(sql, params)),
      all: (sql, params) => (seen.push(sql), store.all(sql, params)),
      batch: (statements) => (seen.push(...statements.map((s) => s.sql)), store.batch(statements)),
      close: () => store.close(),
    };
    return { seen, wrapped };
  };

  it("reads no notes and writes nothing at a start where nothing was deleted", async () => {
    const { engine, store } = await setup();
    await importMedia(engine);
    const clock: Clock = { now: () => Date.UTC(2026, 11, 18, 9, 0, 0) };
    await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) }); // runs the first cleanup and clears the row
    const { seen, wrapped } = spy(store);
    await createEngine({ store: wrapped, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
    expect(seen.filter((sql) => /\bFROM note\b|\bDELETE\b|\bINSERT\b/i.test(sql))).toEqual([]);
  });

  it("runs after a card is deleted, and not again after that", async () => {
    const { engine, store } = await setup();
    const { cards } = await importMedia(engine);
    const clock: Clock = { now: () => Date.UTC(2026, 11, 18, 9, 0, 0) };
    const start = (s: Store) => createEngine({ store: s, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
    await start(store);
    await engine.deleteCard(cards.find((c) => c.front.includes("<img"))!.id);
    const first = spy(store);
    await start(first.wrapped);
    expect(first.seen.some((sql) => /\bFROM note\b/.test(sql))).toBe(true);
    const second = spy(store);
    await start(second.wrapped);
    expect(second.seen.some((sql) => /\bFROM note\b/.test(sql))).toBe(false);
  });

  it("runs after a card text edit drops a file", async () => {
    const { engine, store } = await setup();
    const { cards } = await importMedia(engine);
    const clock: Clock = { now: () => Date.UTC(2026, 11, 18, 9, 0, 0) };
    await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
    await engine.editCard(cards.find((c) => c.front.includes("<img"))!.id, { front: "hus", back: "house" });
    await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
    expect((await store.all<{ name: string }>("SELECT name FROM media")).map((r) => r.name)).toEqual(["huske.wav"]);
  });
});
