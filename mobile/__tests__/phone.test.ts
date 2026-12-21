import { readFileSync } from "node:fs";
import { mediaRefs, type Card, type Engine } from "../../app/src/engine";
import { startEngine } from "../src/engine";

/**
 * The app's own start-up (`startEngine`), with Node in place of the two native modules. The database stand-in caches
 * connections by name as expo-sqlite does, and the engine gets no `crypto` but the one the app installs.
 */
/** How often the native SHA-1 ran, over all the phones below. */
let mockHashes = 0;
jest.mock("expo-sqlite", () => {
  const { nodeExpoDb } = jest.requireActual("../test/node-expo-db");
  const cache = new Map<string, unknown>();
  return {
    openDatabaseAsync: async (name: string, options?: { useNewConnection?: boolean }) => {
      if (options?.useNewConnection) return nodeExpoDb();
      if (!cache.has(name)) cache.set(name, nodeExpoDb());
      return cache.get(name);
    },
    deserializeDatabaseAsync: async (bytes: Uint8Array) => nodeExpoDb(bytes),
  };
});
jest.mock("expo-crypto", () => {
  const { createHash, randomFillSync, randomUUID } = jest.requireActual("node:crypto");
  return {
    CryptoDigestAlgorithm: { SHA1: "SHA-1" },
    randomUUID: () => randomUUID(),
    getRandomValues: (a: Uint8Array) => randomFillSync(a),
    digest: async (_: string, bytes: Uint8Array) => {
      mockHashes++;
      return new Uint8Array(createHash("sha1").update(bytes).digest()).buffer;
    },
  };
});

const fixture = new Uint8Array(readFileSync(`${__dirname}/../../app/tests/fixtures/apkg/media.apkg`));

/** A new phone: the app's database starts empty. */
const phone = async () => {
  let engine: Engine;
  await jest.isolateModulesAsync(async () => {
    engine = await (require("../src/engine") as { startEngine: typeof startEngine }).startEngine();
  });
  return engine!;
};

/** What must survive a backup or an export, for every card of every deck. */
const progress = async (engine: Engine) => {
  const cards: Card[] = [];
  for (const deck of await engine.listDecks()) cards.push(...(await engine.listCards(deck.id)));
  return cards
    .map((c) => ({ front: c.front, back: c.back, state: c.state, due: c.due === null ? null : Math.floor(c.due / 1000) }))
    .sort((a, b) => (a.front + a.back).localeCompare(b.front + b.back));
};

const mediaNames = async (engine: Engine) => {
  const names = (await progress(engine)).flatMap((c) => {
    const { images, sounds } = mediaRefs(c.front + c.back);
    return [...images, ...sounds];
  });
  return [...(await engine.media(names)).keys()].sort();
};

it("imports, rates, backs up, restores and exports", async () => {
  const engine = await phone();
  await engine.importApkg(fixture);
  const [deck] = await engine.listDecks();
  const run = await engine.startRun(deck!.id);
  await run.rate("good");
  const rated = await progress(engine);
  expect(rated.some((c) => c.state !== "new")).toBe(true);
  const media = await mediaNames(engine);
  expect(media.length).toBeGreaterThan(0);

  // Both make their file in a database in memory. At the same time, they must not get the same one.
  const [backup, apkg] = await Promise.all([engine.backup(), engine.exportApkg(deck!.id)]);

  await engine.deleteCard((await engine.listCards(deck!.id))[0]!.id);
  expect((await progress(engine)).length).toBe(rated.length - 1);
  await engine.restore(backup);
  expect(await progress(engine)).toEqual(rated);

  const second = await phone();
  expect(await second.listDecks()).toEqual([]);
  await second.restore(backup);
  expect(await progress(second)).toEqual(rated);
  expect(await mediaNames(second)).toEqual(media);

  const third = await phone();
  await third.importApkg(apkg);
  expect(await progress(third)).toEqual(rated);
  expect(await mediaNames(third)).toEqual(media);

  // SHA-1 came from the native module, not from the engine's own fallback.
  expect(mockHashes).toBeGreaterThan(0);
});
