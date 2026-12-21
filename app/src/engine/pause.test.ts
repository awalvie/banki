import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { createEngine, type Clock } from "./engine";
import { makeImporter } from "./import/import-apkg";
import { SCHEDULE_COLUMNS } from "./review";

const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/apkg/${name}`, import.meta.url)));
const DAY = 86_400_000;
/** The day the fixtures were exported. */
const EXPORTED = Date.parse("2026-12-01T10:00:00Z");

const setup = async (start = EXPORTED) => {
  const store = await memoryStore();
  let t = start;
  const clock: Clock & { set(ms: number): void } = { now: () => t, set: (ms) => (t = ms) };
  const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile }), backup: testBackup(store), exporter: testExporter(store, clock) });
  return { store, clock, engine };
};

const withCards = async (n: number) => {
  const ctx = await setup();
  const deck = await ctx.engine.createDeck("Norsk");
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push((await ctx.engine.addCard(deck.id, { front: `f${i}`, back: `b${i}` })).id);
  return { ...ctx, deck, ids };
};

const fronts = (cards: { front: string }[]) => cards.map((c) => c.front);
const byFront = async (engine: Awaited<ReturnType<typeof setup>>["engine"], deckId: number, front: string) =>
  (await engine.listCards(deckId)).find((c) => c.front === front)!;

describe("pause", () => {
  it("takes a card out of the counts and the run, and unpause puts it back", async () => {
    const { engine, deck, ids } = await withCards(2);
    await engine.setPaused([ids[0]], true);
    expect((await engine.getCard(ids[0]))!.paused).toBe(true);
    expect((await engine.listDecks())[0]).toMatchObject({ cards: 2, new: 1 });
    expect((await engine.startRun(deck.id)).cardsLeft()).toBe(1);
    await engine.setPaused([ids[0]], false);
    expect((await engine.getCard(ids[0]))!.paused).toBe(false);
    expect((await engine.startRun(deck.id)).cardsLeft()).toBe(2);
  });

  it("never changes the schedule, so an overdue card is due at once when unpaused", async () => {
    const { store, clock, engine, deck, ids } = await withCards(1);
    await (await engine.startRun(deck.id)).rate("easy");
    const schedule = () => store.all(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [ids[0]]);
    const before = await schedule();
    await engine.setPaused(ids, true);
    clock.set(EXPORTED + 400 * DAY);
    expect((await engine.listDecks())[0].due).toBe(0);
    await engine.setPaused(ids, false);
    expect(await schedule()).toEqual(before);
    expect((await engine.listDecks())[0].due).toBe(1);
  });

  it("pauses one card of a two-way note, not its partner", async () => {
    const { engine } = await setup();
    const { decks } = await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const card = (await engine.listCards(decks[0].id)).find((c) => c.linked)!;
    await engine.setPaused([card.id], true);
    expect((await engine.listCards(decks[0].id)).filter((c) => c.paused).map((c) => c.id)).toEqual([card.id]);
  });

  it("lists and counts only paused cards, with search and pages, in the deck and its sub-decks", async () => {
    const { engine } = await setup();
    const { decks } = await engine.importApkg(bytesOf("subdecks.apkg"));
    const top = (await engine.listDecks())[0];
    expect(decks.length).toBeGreaterThan(1);
    const all = await engine.listCards(top.id);
    const chosen = [all[0], all[2], all[4]];
    await engine.setPaused(chosen.map((c) => c.id), true);
    expect(await engine.countCards(top.id, "", { paused: true })).toBe(3);
    const first = await engine.listCards(top.id, "", { paused: true, limit: 2 });
    const rest = await engine.listCards(top.id, "", { paused: true, after: first[1].id, limit: 2 });
    expect(fronts([...first, ...rest])).toEqual(fronts(chosen));
    expect(fronts(await engine.listCards(top.id, chosen[1].front, { paused: true }))).toContain(chosen[1].front);
    expect(await engine.countCards(top.id, "no such text", { paused: true })).toBe(0);
  });

  it("unpauses every paused card of a deck and gives their ids", async () => {
    const { engine, deck, ids } = await withCards(3);
    const other = await engine.createDeck("Other");
    const far = await engine.addCard(other.id, { front: "x", back: "y" });
    await engine.setPaused([ids[0], ids[2], far.id], true);
    expect((await engine.unpauseAll(deck.id)).sort()).toEqual([ids[0], ids[2]]);
    expect(await engine.countCards(deck.id, "", { paused: true })).toBe(0);
    expect((await engine.getCard(far.id))!.paused).toBe(true);
  });

  it("tells the listeners, as a change to the cards", async () => {
    const { engine, deck, ids } = await withCards(1);
    let calls = 0;
    engine.onContentChange(() => calls++);
    await engine.setPaused(ids, true);
    await engine.unpauseAll(deck.id);
    expect(calls).toBe(2);
  });

  it("drops a card from a run that is paused during it", async () => {
    const { engine, deck, ids } = await withCards(3);
    const run = await engine.startRun(deck.id);
    await engine.setPaused([ids[0]], true);
    await run.refresh();
    expect(run.current()!.front).toBe("f1");
    expect(run.cardsLeft()).toBe(2);
    // One that waits further back goes when its turn comes.
    await engine.setPaused([ids[2]], true);
    await run.rate("easy");
    expect(run.current()).toBeNull();
    expect(run.cardsLeft()).toBe(0);
  });

  it("Undo of a rating on a card paused since takes the rating back, and keeps the card out", async () => {
    const { engine, deck, ids } = await withCards(2);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    await engine.setPaused([ids[0]], true);
    expect((await run.undo())!.card).toMatchObject({ state: "new", paused: true });
    expect(run.current()!.id).toBe(ids[1]);
  });

  it("goes into an export, and an unpaused card too", async () => {
    const a = await setup();
    const { decks } = await a.engine.importApkg(bytesOf("suspended.apkg"));
    const huske = await byFront(a.engine, decks[0].id, "huske");
    const kanskje = await byFront(a.engine, decks[0].id, "kanskje");
    await a.engine.setPaused([huske.id], false);
    await a.engine.setPaused([kanskje.id], true);
    const b = await setup();
    const imported = await b.engine.importApkg(await a.engine.exportApkg((await a.engine.listDecks())[0].id));
    expect((await byFront(b.engine, imported.decks[0].id, "huske")).paused).toBe(false);
    expect((await byFront(b.engine, imported.decks[0].id, "kanskje")).paused).toBe(true);
  });

  it("is left alone by Update it", async () => {
    const { engine } = await setup();
    const { decks } = await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const all = await engine.listCards(decks[0].id);
    await engine.setPaused([all[0].id], true);
    await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect((await engine.getCard(all[0].id))!.paused).toBe(true);
  });
});
