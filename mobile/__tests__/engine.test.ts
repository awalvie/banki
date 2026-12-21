import { readFileSync } from "node:fs";
import { createEngine, makeBackup, makeImporter } from "../../app/src/engine";
import { makeExporter } from "../../app/src/engine/export/export-apkg";
import { makeOpenFile } from "../src/expo-store";
import { nodeDriver } from "../test/node-expo-db";

// The whole engine on ExpoStore: import a real Anki deck, review a card, see the new due date.
const fixture = new Uint8Array(readFileSync(`${__dirname}/../../app/tests/fixtures/apkg/basic-new.apkg`));
const openFile = makeOpenFile(nodeDriver);

it("imports an Anki deck, rates a card and keeps the new due date", async () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  const clock = { now: () => now };
  const store = await openFile();
  const parts = { store, openFile };
  const engine = await createEngine({ store, clock, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) });

  const result = await engine.importApkg(fixture);
  const [deck] = await engine.listDecks();
  expect(deck!.cards).toBe(result.decks[0]!.cards);
  expect(deck!.due).toBeGreaterThan(0);

  const run = await engine.startRun(deck!.id);
  const card = run.current()!;
  await run.rate("good");
  const after = (await engine.getCard(card.id))!;
  expect(after.due).toBeGreaterThan(now);
  expect(after.due).not.toBe(card.due);
  const [saved] = await store.all<{ due: number }>("SELECT due FROM card WHERE id = ?", [card.id]);
  expect(saved!.due).toBe(after.due);
});
