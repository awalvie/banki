import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter, testImporter } from "../test/memory-store";
import { BackupTooNew, BrokenBackup, makeBackup, NotABackup } from "./backup";
import { createEngine } from "./engine";
import { MIGRATIONS } from "./schema";
import type { Clock } from "./engine";
import { OutOfRoom, type Store } from "./store";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const clock: Clock = { now: () => Date.UTC(2026, 11, 18, 9, 0, 0) };

/** An engine on its own empty store. */
const setup = async () => {
  const store = await memoryStore();
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  return { store, engine };
};

/** Every row of every data table, in a fixed order, so two stores can be compared. */
/** `card.shows` is worked out again after a restore (`shows.test.ts`), so it is not compared. */
const dump = async (store: Store) =>
  Object.fromEntries(
    await Promise.all(
      [["deck", "id"], ["note", "id"], ["card", "id"], ["review", "id"], ["media", "name"]].map(async ([table, key]) => [table, (await store.all(`SELECT * FROM ${table} ORDER BY ${key}`)).map(({ shows: _, ...row }) => row)] as const),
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
    await refused(await other.file(), NotABackup);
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

/** A backup file changed by SQL, as a hostile or odd file would be. `foreign_keys` is off so a table can be dropped. */
const crafted = async (change: string[]) => {
  const { engine, store } = await filled();
  const file = await openFile(await engine.backup());
  await file.run("PRAGMA foreign_keys = OFF");
  for (const sql of change) await file.run(sql);
  return { file: await file.file(), source: store };
};

describe("a backup file that is made up", () => {
  const refusedFile = async (change: string[]) => {
    const { file } = await crafted(change);
    const { store, engine } = await filled();
    const before = await dump(store);
    await expect(engine.restore(file)).rejects.toBeInstanceOf(BrokenBackup);
    expect(await dump(store)).toEqual(before);
  };

  it("refuses a view where a table should be", () => refusedFile(["DROP TABLE review", "CREATE VIEW review AS SELECT 1 AS id"]));
  it("refuses a table that is missing", () => refusedFile(["DROP TABLE media"]));
  it("refuses a table that lacks a column", () => refusedFile(["DROP TRIGGER sync_card_update", "ALTER TABLE card DROP COLUMN flags"]));
  it("refuses a file with a damaged schema page", async () => {
    const { file } = await crafted([]);
    const { store, engine } = await filled();
    const before = await dump(store);
    file.fill(0xff, 100, 200);
    await expect(engine.restore(file)).rejects.toBeInstanceOf(BrokenBackup);
    expect(await dump(store)).toEqual(before);
  });

  it("restores a file with an extra column, with a hostile name, and leaves the column out", async () => {
    const hostile = 'x"); DROP TABLE card; --';
    const { file, source: store } = await crafted([`ALTER TABLE card ADD COLUMN "${hostile.replaceAll('"', '""')}" TEXT DEFAULT 'boo'`]);
    const target = await setup();
    await target.engine.restore(file);
    expect(await dump(target.store)).toEqual(await dump(store));
  });

  it("ignores a view or a trigger the file adds", async () => {
    const { file, source: store } = await crafted([
      "CREATE VIEW extra AS SELECT 1",
      "CREATE TRIGGER sneaky AFTER INSERT ON card BEGIN DELETE FROM deck; END",
    ]);
    const target = await setup();
    await target.engine.restore(file);
    expect(await dump(target.store)).toEqual(await dump(store));
  });
});

describe("sub-decks", () => {
  /** A tree: Norsk > Verb > Past, and the child Verb re-parented to a parent with a higher id. */
  const tree = async () => {
    const { store, engine } = await setup();
    const norsk = await engine.createDeck("Norsk");
    const verb = await engine.createDeck("Verb");
    const past = await engine.createDeck("Past");
    const other = await engine.createDeck("Other");
    // Parents with a higher id than their child, and a key an import sets.
    await store.run("UPDATE deck SET parent_id = ?, import_key = ? WHERE id = ?", [other.id, "k1", norsk.id]);
    await store.run("UPDATE deck SET parent_id = ? WHERE id = ?", [norsk.id, verb.id]);
    await store.run("UPDATE deck SET parent_id = ? WHERE id = ?", [verb.id, past.id]);
    await engine.addCard(past.id, { front: "gikk", back: "went" });
    return { store, engine, ids: { norsk: norsk.id, verb: verb.id, past: past.id, other: other.id } };
  };

  it("round trips a tree, a child with a lower id than its parent, and import_key", async () => {
    const { store, engine } = await tree();
    const target = await setup();
    await target.engine.restore(await engine.backup());
    expect(await dump(target.store)).toEqual(await dump(store));
    expect((await dump(target.store)).deck.some((d) => (d as { import_key: string | null }).import_key === "k1")).toBe(true);
    expect((await target.engine.listDecks()).map((d) => d.name)).toEqual(["Other"]);
  });

  it("leaves out a deck whose parent is deleted, with its tree", async () => {
    const { store, engine, ids } = await tree();
    // Only the parent is marked deleted (the engine marks a whole tree).
    await store.run("UPDATE deck SET deleted_at = ? WHERE id = ?", [clock.now(), ids.verb]);
    const target = await setup();
    await target.engine.restore(await engine.backup());
    const kept = (await dump(target.store)).deck.map((d) => (d as { id: number }).id).sort();
    expect(kept).toEqual([ids.norsk, ids.other].sort());
    expect((await dump(target.store)).card).toEqual([]);
  });
});

describe("a backup from an older banki", () => {
  it("is brought up to date when it is restored", async () => {
    // A database at version 11: before sub-decks, with a deck named "Norsk::Verb".
    const old = await openFile();
    await old.run("PRAGMA foreign_keys = ON");
    for (const [i, step] of MIGRATIONS.slice(0, 11).entries()) {
      if (typeof step !== "string") throw new Error("expected SQL");
      await old.run(step);
      await old.run(`PRAGMA user_version = ${i + 1}`);
    }
    await old.run("INSERT INTO deck (id, name, emoji, cover, new_per_day, created_at) VALUES (1, 'Norsk::Verb', '📚', 'sun', 10, 1)");
    await old.run("INSERT INTO note (id, guid, kind, fields, field_names, tags, mod) VALUES (1, 'g', 'basic', '[\"hus\",\"house\"]', '[\"Front\",\"Back\"]', '[]', 1)");
    await old.run("INSERT INTO card (id, deck_id, note_id, ord, created_at) VALUES (1, 1, 1, 0, 1)");
    await old.run("INSERT INTO review (card_id, reviewed_at, rating, kind) VALUES (1, 2, 3, 'review')");
    await old.run("INSERT INTO media (name, bytes) VALUES ('a.png', x'89504e47')");
    await old.run("PRAGMA application_id = 1650552427");

    const target = await setup();
    await target.engine.restore(await old.file());
    const [norsk] = await target.engine.listDecks();
    expect(norsk).toMatchObject({ name: "Norsk", children: [{ name: "Verb", cards: 1 }] });
    expect((await dump(target.store)).review).toHaveLength(1);
    expect((await dump(target.store)).media).toHaveLength(1);
    expect((await target.store.all<{ user_version: number }>("PRAGMA user_version"))[0].user_version).toBe(MIGRATIONS.length);
  });
});

describe("content changes", () => {
  it("tell the listener after adds, edits, deletes, imports and restores, but not after a rating", async () => {
    const { engine } = await setup();
    let seen = 0;
    const stop = engine.onContentChange(() => void seen++);
    const deck = await engine.createDeck("Norsk");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    await engine.editCard(card.id, { front: "a", back: "c" });
    expect(seen).toBe(3);
    await (await engine.startRun(deck.id)).rate("good");
    expect(seen).toBe(3);
    const gone = await engine.deleteCard(card.id);
    await gone.undo();
    expect(seen).toBe(5);
    await engine.restore(await engine.backup());
    expect(seen).toBe(6);
    stop();
    await engine.renameDeck(deck.id, "Norsk 2");
    expect(seen).toBe(6);
  });
});

describe("restoring over a database that cannot be read", () => {
  /** A store whose file is not a database, until `replaceStore` swaps in a new one. `replaced` counts the swaps. */
  const unreadable = async () => {
    let live: Store | null = null;
    let fresh = await memoryStore();
    const broken = () => Promise.reject(new Error("file is not a database"));
    const store: Store = {
      run: (sql, params) => (live ?? { run: broken }).run(sql, params),
      all: ((sql, params) => (live ?? { all: broken }).all(sql, params)) as Store["all"],
      batch: (s) => (live ?? { batch: broken }).batch(s),
      close: async () => {},
    };
    const state = { replaced: 0 };
    const replaceStore = async () => {
      state.replaced++;
      live = fresh;
    };
    fresh = await memoryStore();
    const engine = await filled();
    const backup = makeBackup({ store, openFile, replaceStore });
    return { store, backup, state, file: await engine.engine.backup(), before: await dump(engine.store), fresh: () => fresh };
  };

  it("makes a new database from a good backup", async () => {
    const { backup, state, file, before, fresh } = await unreadable();
    await backup.restore(file);
    expect(state.replaced).toBe(1);
    expect(await dump(fresh())).toEqual(before);
  });

  it("keeps the old file when the backup is broken", async () => {
    const { backup, state, file } = await unreadable();
    file.fill(0xff, 100, 200);
    await expect(backup.restore(file)).rejects.toBeInstanceOf(BrokenBackup);
    await expect(backup.restore(file.subarray(0, 50))).rejects.toBeInstanceOf(NotABackup);
    expect(state.replaced).toBe(0);
  });
});
