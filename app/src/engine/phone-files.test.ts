import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";

/**
 * The web side of `just android-test`: files move between the phone app and this engine. It runs only when that
 * recipe gives it a folder in PHONE_DIR.
 */
const dir = process.env.PHONE_DIR;
const step = process.env.PHONE_STEP;
const clock = { now: () => Date.now() };

const setup = async () => {
  const store = await memoryStore();
  return { store, engine: await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) }) };
};

describe.skipIf(!dir)("files between the phone and the web", () => {
  it.skipIf(step !== "fixtures")("makes a deck big enough to watch and to cancel", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Big deck");
    for (let i = 0; i < 20_000; i++) await engine.addCard(deck.id, { front: `front ${i}`, back: `back ${i}` });
    writeFileSync(`${dir}/big.apkg`, await engine.exportApkg(deck.id));
  }, 300_000);

  it.skipIf(step !== "check")("restores the phone's backup, reads its export, and makes a backup for the phone", async () => {
    const { store, engine } = await setup();
    await engine.restore(new Uint8Array(readFileSync(`${dir}/phone.banki`)));
    const decks = await engine.listDecks();
    expect(decks.map((d) => d.name)).toContain("Norsk ord");
    const [{ n }] = await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review");
    expect(n).toBeGreaterThan(0);

    const other = await setup();
    const result = await other.engine.importApkg(new Uint8Array(readFileSync(`${dir}/phone.apkg`)));
    expect(result.hasScheduling).toBe(true);

    await engine.createDeck("From the web");
    writeFileSync(`${dir}/web.banki`, await engine.backup());
  });
});
