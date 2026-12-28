import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { flatDecks, type Engine } from "./engine";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const START = Date.parse("2026-12-01T10:00:00Z");
const tree = async (engine: Engine) => flatDecks(await engine.listDecks()).map((d) => [d.name, d.cards]);

const setup = async () => {
  const { engine } = await testApp(START);
  const mine = await engine.createDeck("Mine");
  await engine.addCard(mine.id, { front: "hus", back: "house" });
  return { engine, mine };
};

describe("an Anki file into a deck that is here", () => {
  it("puts every card in that deck, makes no deck, and can be taken back", async () => {
    const { engine, mine } = await setup();
    const result = await engine.importApkg(fixture("basic-new.apkg"), { into: mine.id });
    expect(result.decks).toMatchObject([{ id: mine.id, name: "Mine", cards: 5 }]);
    expect(result.update).toEqual({ updated: 0, added: 5, kept: 0, skipped: 0 });
    expect(await tree(engine)).toEqual([["Mine", 6]]);
    expect(await engine.undoImport(result.made!)).toBe(true);
    expect(await tree(engine)).toEqual([["Mine", 1]]);
  });

  it("puts the cards of sub-decks in the one deck", async () => {
    const { engine, mine } = await setup();
    const { update } = await engine.importApkg(fixture("subdecks.apkg"), { into: mine.id });
    expect(update!.added).toBeGreaterThan(0);
    expect(await tree(engine)).toEqual([["Mine", 1 + update!.added]]);
  });

  it("leaves the cards that are here where they are, and offers no undo", async () => {
    const { engine, mine } = await setup();
    await engine.importApkg(fixture("basic-new.apkg"));
    const { update, made } = await engine.importApkg(fixture("basic-new.apkg"), { into: mine.id });
    expect(update).toEqual({ updated: 0, added: 0, kept: 5, skipped: 0 });
    expect(made).toBeUndefined();
    expect((await tree(engine)).sort()).toEqual([["Mine", 1], ["Norsk ord", 5]]);
  });

  it("shows the cards first and saves nothing", async () => {
    const { engine, mine } = await setup();
    let changes = 0;
    engine.onContentChange(() => changes++);
    const look = await engine.lookApkg(fixture("basic-new.apkg"), { into: mine.id });
    expect(look.update).toEqual({ updated: 0, added: 5, kept: 0, skipped: 0 });
    expect(look.cards!.added).toHaveLength(5);
    expect(look.cards!.added[0]).toEqual({ front: "huske", back: "to remember" });
    expect(look.cards!.changed).toEqual([]);
    expect(await tree(engine)).toEqual([["Mine", 1]]);
    expect(changes).toBe(0);
  });

  it("shows the old text of a card that changes, and then does what it showed", async () => {
    const { engine } = await setup();
    await engine.importApkg(fixture("reimport-v1.apkg"));
    const { cards, update } = await engine.lookApkg(fixture("reimport-v2.apkg"), { ifHere: "update" });
    expect(update!.updated).toBeGreaterThan(0);
    expect(cards!.added).toHaveLength(update!.added);
    expect(cards!.changed).toEqual([{ front: "kanskje", back: "perhaps", was: { front: "kanskje", back: "maybe" } }]);
    expect(cards!.progress.map((c) => c.front)).toEqual(["selvfølgelig"]);
    expect(cards!.progressCount + cards!.changed.length).toBe(update!.updated);
    expect((await engine.importApkg(fixture("reimport-v2.apkg"), { ifHere: "update" })).update).toEqual(update);
  });

  it("adds nothing when the deck is gone", async () => {
    const { engine, mine } = await setup();
    await expect(engine.importApkg(fixture("basic-new.apkg"), { into: 999 })).rejects.toThrow("no deck");
    expect(await tree(engine)).toEqual([[mine.name, 1]]);
  });
});
