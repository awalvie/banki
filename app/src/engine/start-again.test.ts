import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { openFile } from "../test/memory-store";
import { SCHEDULE_COLUMNS } from "./review";
import type { Schedule } from "./schedule";
import { readApkg } from "./apkg/read-apkg";
import { answersOf } from "./import/answers";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

const setup = async () => {
  const app = await testApp(at(18, 10));
  const deck = await app.engine.createDeck("Norsk ord");
  const add = async (front: string) => (await app.engine.addCard(deck.id, { front, back: `${front} back` }, { tags: ["ord"] })).id;
  const huske = await add("huske");
  const kanskje = await add("kanskje");
  /** Rate every card of today's run. */
  const study = async (rating: "again" | "good" | "easy") => {
    const run = await app.engine.startRun(deck.id);
    for (let i = 0; run.current() && i < 10; i++) await run.rate(rating);
  };
  const card = async (id: number) =>
    (await app.store.all<Schedule & { suspended: number; flags: number; position: number | null }>(`SELECT ${SCHEDULE_COLUMNS}, suspended, flags, position FROM card WHERE id = ?`, [id]))[0];
  const log = (id: number) => app.store.all<{ rating: number; kind: string }>("SELECT rating, kind FROM review WHERE card_id = ? ORDER BY reviewed_at, id", [id]);
  return { ...app, deck, huske, kanskje, study, card, log };
};

describe("start a card again", () => {
  it("makes it new, keeps its history, counts, star, pause and tags, and Undo puts the exact schedule back", async () => {
    const { engine, clock, huske, study, card, log, store } = await setup();
    await study("easy");
    clock.set(at(27, 10));
    await study("again");
    await engine.setStarred([huske], true);
    await engine.setPaused([huske], true);
    await store.run("UPDATE card SET lapses = 9, position = 4 WHERE id = ?", [huske]);
    const before = await card(huske);
    const rows = await log(huske);
    clock.pass(60_000);

    const done = await engine.startAgain([huske]);
    expect(done.count).toBe(1);
    expect(await card(huske)).toEqual({
      ...before, state: "new", due: null, stability: null, difficulty: null, step: 0, last_review: null, modified_at: clock.now(),
    });
    expect(await log(huske)).toEqual([...rows, { rating: 0, kind: "reset" }]);
    expect((await engine.getCard(huske))!).toMatchObject({ state: "new", starred: true, paused: true, tags: ["ord"] });

    await done.undo();
    expect(await card(huske)).toEqual(before);
    expect(await log(huske)).toEqual(rows);
  });

  it("saves no rating for the old schedule when the card starts again while it is on screen", async () => {
    const { engine, clock, deck, huske, study, card, log } = await setup();
    await study("easy");
    clock.set(at(27, 10));
    const run = await engine.startRun(deck.id);
    expect(run.current()!.id).toBe(huske);
    await engine.startAgain([huske]);
    await run.rate("good");
    expect(await card(huske)).toMatchObject({ state: "new", due: null });
    expect((await log(huske)).at(-1)).toEqual({ rating: 0, kind: "reset" });
  });

  it("leaves a card that is new as it is", async () => {
    const { engine, huske, kanskje, card, log } = await setup();
    const before = await card(huske);
    expect((await engine.startAgain([huske, kanskje])).count).toBe(0);
    expect(await card(huske)).toEqual(before);
    expect(await log(huske)).toEqual([]);
  });

  it("is a new card for the next run, and is scheduled as one", async () => {
    const { engine, clock, deck, huske, study } = await setup();
    await study("easy");
    clock.set(at(19, 10));
    await engine.startAgain([huske]);
    expect((await engine.listDecks())[0]).toMatchObject({ new: 1, newAvailable: 1 });
    const run = await engine.startRun(deck.id);
    expect(run.current()!.id).toBe(huske);
    const fresh = await (await setup()).engine.startRun(deck.id);
    expect(run.intervals()).toEqual(fresh.intervals());
  });

  it("does not take a second place of today's new cards when it is studied again the same day", async () => {
    const { engine, clock, deck, huske, study } = await setup();
    await engine.setNewPerDay(deck.id, 3);
    await study("easy");
    clock.pass(60_000);
    await engine.startAgain([huske]);
    await engine.addCard(deck.id, { front: "bil", back: "car" });
    await study("easy");
    // Two cards were new today, so the third place is still free for bil.
    expect((await engine.listDecks())[0]).toMatchObject({ new: 1, newAvailable: 1 });
  });

  it("leaves a card that was rated since, on Undo", async () => {
    const { engine, clock, huske, study, card, log } = await setup();
    await study("easy");
    clock.pass(60_000);
    const done = await engine.startAgain([huske]);
    clock.pass(60_000);
    await study("good");
    const now = await card(huske);
    const rows = await log(huske);
    await done.undo();
    expect(await card(huske)).toEqual(now);
    expect(await log(huske)).toEqual(rows);
  });

  it("is not a rating: it does not count for the backup hint or in progress", async () => {
    const { engine, clock, huske, study } = await setup();
    await study("easy");
    const start = clock.now();
    clock.pass(60_000);
    await engine.startAgain([huske]);
    expect(await engine.ratingsSince(start)).toBe(0);
  });

  it("goes to Anki as Anki's own reset: a new card, a manual row with no ease, and no old answers for FSRS", async () => {
    const { engine, clock, deck, huske, study } = await setup();
    await study("easy");
    clock.set(at(27, 10));
    await engine.startAgain([huske]);
    const out = await readApkg(await engine.exportApkg(deck.id), { openStore: openFile });
    const card = out.cards.find((c) => c.state === "new")!;
    expect(card).toMatchObject({ state: "new", memory: null, interval: 0, ease: 0, reps: 1 });
    const rows = out.reviews.filter((r) => r.cardId === card.id);
    expect(rows.map((r) => [r.kind, r.rating, r.factor])).toEqual([[expect.any(String), 4, expect.any(Number)], ["manual", 0, 0]]);
    expect(answersOf(rows)).toEqual([]);
  });

  it("keeps the reset when the older file is imported again", async () => {
    const { engine, clock, deck, huske, study, card } = await setup();
    await study("easy");
    const older = await engine.exportApkg(deck.id);
    clock.set(at(20, 10));
    await engine.startAgain([huske]);
    await engine.importApkg(older, { ifHere: "update" });
    expect((await card(huske)).state).toBe("new");
  });
});
