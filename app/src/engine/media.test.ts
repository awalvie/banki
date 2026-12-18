import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";
import type { Clock } from "./engine";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const HOUR = 3_600_000;

const setup = async () => {
  const store = await memoryStore();
  let now = Date.UTC(2026, 11, 18, 9, 0, 0);
  const clock: Clock = { now: () => now };
  const start = () => createEngine({ store, clock, importer: testImporter(store, clock) });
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
  it("keeps the files when a card is deleted and put back", async () => {
    const { engine, store } = await setup();
    const { cards } = await importMedia(engine);
    const card = cards.find((c) => c.front.includes("<img"))!;
    const deleted = await engine.deleteCard(card.id);
    expect(await store.all("SELECT name FROM media")).toHaveLength(2);
    expect((await deleted.undo()).front).toBe(card.front);
    expect(await store.all("SELECT name FROM media")).toHaveLength(2);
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
