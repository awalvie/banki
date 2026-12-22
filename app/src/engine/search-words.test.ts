/** The words the search keeps: an edit reads only what it changed, also when it lands in the middle of a search. */
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine } from "./engine";
import { makeImporter } from "./import/import-apkg";
import type { SqlValue, Store } from "./store";

const setup = async (cards: number) => {
  const clock = { now: () => Date.parse("2026-12-01T10:00:00Z") };
  const inner = await memoryStore();
  /** The ids of each read of card words, and what to do after the next one. */
  const reads: number[][] = [];
  const next: { after?: () => Promise<unknown> } = {};
  const store: Store = {
    ...inner,
    all: async <T>(sql: string, params?: SqlValue[]) => {
      const rows = await inner.all<T>(sql, params);
      if (sql.includes("AS note_type") && sql.includes("WHERE card.id IN")) {
        reads.push(JSON.parse(params![0] as string));
        const after = next.after;
        next.after = undefined;
        await after?.();
      }
      return rows;
    },
  };
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Big");
  await engine.addList({ deck: { id: deck.id }, cards: Array.from({ length: cards }, (_, i) => ({ front: `front ${i}`, back: `back ${i}`, tags: [] })) });
  const ids = await engine.cardIds(deck.id);
  const read = async (work: () => Promise<unknown>) => {
    reads.length = 0;
    await work();
    return reads.flat();
  };
  return { engine, deck, ids, next, read };
};
const fronts = (cards: { front: string }[]) => cards.map((c) => c.front);

describe("the words the search keeps", () => {
  it("shows the new words after find and replace, and the old ones after undo", async () => {
    const { engine, deck, ids } = await setup(3);
    expect(await engine.countCards(deck.id, "back")).toBe(3);
    const done = await engine.replaceText(ids, { find: "back", to: "rear", matchCase: false });
    expect(await engine.countCards(deck.id, "rear")).toBe(3);
    await done.undo();
    expect(await engine.countCards(deck.id, "rear")).toBe(0);
    expect(await engine.countCards(deck.id, "back")).toBe(3);
  });

  it("reads a card again when its tags change, because a template can show text only on a card with tags", async () => {
    const { engine, deck, ids, read } = await setup(3);
    await engine.countCards(deck.id, "back");
    const tagged = await engine.changeTags([ids[1]], { add: ["verb"] });
    expect(await read(() => engine.countCards(deck.id, "back"))).toEqual([ids[1]]);
    await tagged.undo();
    expect(await read(() => engine.countCards(deck.id, "back"))).toEqual([ids[1]]);
  });

  it("reads in parts", async () => {
    const { engine, deck, read } = await setup(1200);
    const parts = await read(() => engine.countCards(deck.id, "front"));
    expect(parts).toHaveLength(1200);
  });

  it("reads only the edited card again, and none after a move, a pause or a rename", async () => {
    const { engine, deck, ids, read } = await setup(1200);
    await engine.countCards(deck.id, "front");
    await engine.editCard(ids[700]!, { front: "changed 700" });
    expect(await read(async () => expect(await engine.countCards(deck.id, "changed")).toBe(1))).toEqual([ids[700]]);
    await engine.setPaused([ids[1]!], true);
    await engine.renameDeck(deck.id, "Bigger");
    const other = await engine.createDeck("Other");
    await engine.moveCards([ids[2]!], other.id);
    expect(await read(() => engine.countCards(deck.id, "front"))).toEqual([]);
  });

  it("reads an added card, and a card that takes the id of a deleted one", async () => {
    const { engine, deck, ids, read } = await setup(20);
    await engine.countCards(deck.id, "front");
    const gone = await engine.deleteCards([ids[19]!]);
    const added = await engine.addCard(deck.id, { front: "newer", back: "x" });
    expect(await read(async () => expect(await engine.countCards(deck.id, "newer")).toBe(1))).toEqual([added.id]);
    await gone.undo();
    expect(fronts(await engine.listCards(deck.id, "front 19"))).toEqual(["front 19"]);
  });

  it("gives the new words when an edit lands between two parts of a search", async () => {
    const { engine, deck, ids, next } = await setup(1200);
    // After the first part is read: a card of that part and a card of a later one change.
    next.after = async () => {
      await engine.editCard(ids[3]!, { front: "middle early" });
      await engine.editCard(ids[900]!, { front: "middle late" });
    };
    expect(fronts(await engine.listCards(deck.id, "middle"))).toEqual(["middle early", "middle late"]);
    expect(await engine.countCards(deck.id, "front")).toBe(1198);
  });

  it("finds in every deck with the new words when an edit lands in the middle", async () => {
    const { engine, ids, next } = await setup(1200);
    next.after = () => engine.editCard(ids[3]!, { front: "middle early" });
    expect(fronts(await engine.findCards("middle", { limit: 5 }))).toEqual(["middle early"]);
  });
});
