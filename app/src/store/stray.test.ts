import { describe, expect, it, vi } from "vitest";
import { createEngine } from "../engine/engine";
import { makeBackup } from "../engine/backup";
import type { Store } from "../engine/store";
import { memoryStore, openFile, testBackup, testExporter, testImporter } from "../test/memory-store";
import { adoptStray } from "./stray";

const clock = { now: () => Date.UTC(2026, 11, 18, 9) };
const engineOn = (store: Store) => createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
/** A store with one deck of one card and one picture. */
const withDeck = async (name: string) => {
  const store = await memoryStore();
  const engine = await engineOn(store);
  const deck = await engine.createDeck(name);
  await engine.addCard(deck.id, { front: `<img src="${name}.png">`, back: "x" });
  await store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", [`${name}.png`, new Uint8Array([1])]);
  return store;
};
const names = async (store: Store) => (await store.all<{ name: string }>("SELECT name FROM deck ORDER BY name")).map((r) => r.name);
const adopt = (main: Store, stray: Store, checkRoom?: () => Promise<void>) => adoptStray({ main, stray, openFile, checkRoom });

describe("decks left in IndexedDB on an origin that has OPFS", () => {
  it("says nothing when there are none", async () => {
    expect(await adopt(await withDeck("main"), await memoryStore())).toBeNull();
  });

  it("copies them over when banki has no decks, and keeps the old database", async () => {
    const main = await memoryStore();
    const stray = await withDeck("stray");
    expect(await adopt(main, stray)).toBeNull();
    expect(await names(main)).toEqual(["stray"]);
    expect(await main.all("SELECT name FROM media")).toHaveLength(1);
    expect(await main.all("SELECT id FROM card")).toHaveLength(1);
    expect(await names(stray)).toEqual(["stray"]);
  });

  it("does not copy them a second time after the user deletes them all", async () => {
    const main = await memoryStore();
    const stray = await withDeck("stray");
    await adopt(main, stray);
    await main.run("DELETE FROM deck");
    expect(await adopt(main, stray)).toBeNull();
    expect(await names(main)).toEqual([]);
  });

  it("keeps both as they are when both have decks, and gives the old ones as a backup", async () => {
    const main = await withDeck("main");
    const stray = await withDeck("stray");
    const apart = await adopt(main, stray);
    expect(await names(main)).toEqual(["main"]);
    const restored = await memoryStore();
    await engineOn(restored);
    await makeBackup({ store: restored, openFile }).restore(await apart!.file());
    expect(await names(restored)).toEqual(["stray"]);
  });

  it("asks no more after they are saved, until they change", async () => {
    const main = await withDeck("main");
    const stray = await withDeck("stray");
    await (await adopt(main, stray))!.saved();
    expect(await adopt(main, stray)).toBeNull();
    expect(await names(stray)).toEqual(["stray"]);
    await (await engineOn(stray)).createDeck("later");
    expect(await adopt(main, stray)).not.toBeNull();
  });

  it("offers them as a file when the copy fails", async () => {
    const main = await memoryStore();
    const stray = await withDeck("stray");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await adopt(main, stray, async () => { throw new Error("no room"); })).not.toBeNull();
    expect(await names(main)).toEqual([]);
    expect(await names(stray)).toEqual(["stray"]);
  });
});
