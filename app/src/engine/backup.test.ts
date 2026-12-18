import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testImporter } from "../test/memory-store";
import { BackupTooNew, BrokenBackup, makeBackup, NotABackup } from "./backup";
import { createEngine } from "./engine";
import type { Clock } from "./engine";
import { OutOfRoom, type Store } from "./store";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const clock: Clock = { now: () => Date.UTC(2026, 11, 18, 9, 0, 0) };

/** An engine on its own empty store. */
const setup = async () => {
  const store = await memoryStore();
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store) });
  return { store, engine };
};

/** Every row of every data table, in a fixed order, so two stores can be compared. */
const dump = async (store: Store) =>
  Object.fromEntries(
    await Promise.all(
      [["deck", "id"], ["note", "id"], ["card", "id"], ["review", "id"], ["media", "name"]].map(async ([table, key]) => [table, await store.all(`SELECT * FROM ${table} ORDER BY ${key}`)] as const),
    ),
  );

/** A store with two imported decks (one with media), a rated card and a card added by hand. */
const filled = async () => {
  const { store, engine } = await setup();
  await engine.importApkg(bytesOf("media.apkg"));
  const { decks } = await engine.importApkg(bytesOf("basic-legacy.apkg"));
  await (await engine.startRun(decks[0].id)).rate("good");
  await engine.addCard(decks[0].id, { front: "hund", back: "dog" });
  return { store, engine };
};

describe("backup and restore", () => {
  it("restores a backup into an empty store with the same decks, cards, progress, review rows and media", async () => {
    const { store, engine } = await filled();
    const before = await dump(store);
    expect(before.review.length).toBeGreaterThan(0);
    expect(before.media.length).toBeGreaterThan(0);

    const target = await setup();
    await target.engine.restore(await engine.backup());

    expect(await dump(target.store)).toEqual(before);
    expect(await target.engine.listDecks()).toEqual(await engine.listDecks());
    const deck = (await target.engine.listDecks())[1];
    expect(await target.engine.listCards(deck.id)).toEqual(await engine.listCards(deck.id));
  });

  it("makes a SQLite file that banki marks as its own", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    expect(new TextDecoder().decode(file.subarray(0, 15))).toBe("SQLite format 3");
    expect(new DataView(file.buffer, file.byteOffset).getUint32(68)).toBe(0x62616e6b);
  });

  it("replaces what is in the store now", async () => {
    const { store, engine } = await filled();
    const target = await setup();
    const old = await target.engine.createDeck("Old");
    await target.engine.addCard(old.id, { front: "a", back: "b" });
    await target.engine.restore(await engine.backup());
    expect(await dump(target.store)).toEqual(await dump(store));
    expect((await target.engine.listDecks()).map((d) => d.name)).not.toContain("Old");
  });

  it("leaves out a deck that is deleted", async () => {
    const { engine } = await filled();
    const [first] = await engine.listDecks();
    await engine.deleteDeck(first.id);
    const target = await setup();
    await target.engine.restore(await engine.backup());
    expect((await target.engine.listDecks()).map((d) => d.id)).not.toContain(first.id);
    expect((await dump(target.store)).deck).toHaveLength((await engine.listDecks()).length);
  });

  it("works again after a restore: new cards get new ids and old cards still review", async () => {
    const { engine } = await filled();
    const target = await setup();
    await target.engine.restore(await engine.backup());
    const [, deck] = await target.engine.listDecks();
    const card = await target.engine.addCard(deck.id, { front: "katt", back: "cat" });
    expect((await target.engine.listCards(deck.id)).filter((c) => c.id === card.id)).toHaveLength(1);
    await (await target.engine.startRun(deck.id)).rate("easy");
  });
});

describe("a file that is not a good backup", () => {
  /** Restore `bytes` into a store that holds a deck, and check that the deck is untouched. */
  const refused = async (bytes: Uint8Array, error: new () => Error) => {
    const { store, engine } = await filled();
    const before = await dump(store);
    await expect(engine.restore(bytes)).rejects.toBeInstanceOf(error);
    expect(await dump(store)).toEqual(before);
  };

  it("refuses a file that is not SQLite", async () => refused(bytesOf("basic-legacy.apkg"), NotABackup));
  it("refuses an empty file", async () => refused(new Uint8Array(), NotABackup));

  it("refuses a SQLite file banki did not make", async () => {
    const other = await openFile(new Uint8Array(0).slice());
    await other.run("CREATE TABLE x (a)");
    await refused(other.file(), NotABackup);
  });

  it("refuses a backup from a newer banki", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    new DataView(file.buffer).setUint32(60, 999);
    await refused(file, BackupTooNew);
  });

  it("refuses a backup that is cut off", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    await refused(file.slice(0, Math.floor(file.length / 2)), BrokenBackup);
  });

  it("refuses a backup with a damaged page", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    // Page 1 stays (it holds the header). Scramble the rest of the first third.
    const from = new DataView(file.buffer).getUint16(16);
    for (let i = from; i < file.length / 3; i++) file[i] = (i * 7) & 0xff;
    await refused(file, BrokenBackup);
  });

  it("refuses a backup when there is no room, and changes nothing", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    const { store } = await filled();
    const before = await dump(store);
    const noRoom = makeBackup({ store, openFile, checkRoom: async () => { throw new OutOfRoom(); } });
    await expect(noRoom.restore(file)).rejects.toBeInstanceOf(OutOfRoom);
    expect(await dump(store)).toEqual(before);
  });

  it("changes nothing when the write fails half way", async () => {
    const { engine } = await filled();
    const file = await engine.backup();
    const { store } = await filled();
    const before = await dump(store);
    // A store that fails on the last statement of the write.
    const failing: Store = { ...store, batch: (statements) => store.batch([...statements, { sql: "INSERT INTO deck (id) VALUES (NULL)" }]) };
    await expect(makeBackup({ store: failing, openFile }).restore(file)).rejects.toThrow();
    expect(await dump(store)).toEqual(before);
  });
});

describe("a backup from an older banki", () => {
  it("is brought up to date when it is restored", async () => {
    const { engine, store } = await filled();
    const file = await engine.backup();
    // Make it look like version 10: before media and the cleanup note (the last two migrations).
    const old = await openFile(file);
    const media = await old.all("SELECT * FROM media");
    expect(media.length).toBeGreaterThan(0);
    await old.run("DROP TRIGGER note_gone");
    await old.run("DROP TRIGGER note_changed");
    await old.run("DROP TABLE pending_cleanup");
    await old.run("DROP TABLE media");
    await old.run("PRAGMA user_version = 10");
    const oldFile = old.file();

    const target = await setup();
    await target.engine.restore(oldFile);
    const after = await dump(target.store);
    const before = await dump(store);
    expect({ ...after, media: [] }).toEqual({ ...before, media: [] });
    expect(after.media).toEqual([]);
    expect((await target.store.all<{ user_version: number }>("PRAGMA user_version"))[0].user_version).toBeGreaterThan(10);
  });
});
