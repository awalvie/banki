import { describe, expect, it } from "vitest";
import { apkg, type TestPackage } from "../test/apkg";
import { testApp } from "../test/app";
import { SCHEDULE_COLUMNS } from "./review";
import type { Store } from "./store";

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = new Date(2026, 11, 18, 10).getTime();

const deckWith = async (cards: number, wrap?: (store: Store) => Store) => {
  const app = await testApp(T0, wrap);
  const deck = await app.engine.createDeck("x");
  await app.engine.setNewPerDay(deck.id, cards);
  for (let i = 0; i < cards; i++) await app.engine.addCard(deck.id, { front: `f${i}`, back: "b" });
  return { ...app, deck };
};

const schedules = (store: Store) => store.all(`SELECT id, ${SCHEDULE_COLUMNS} FROM card ORDER BY id`);
const reviews = (store: Store) => store.all("SELECT card_id, reviewed_at, rating, before IS NOT NULL AS banki FROM review ORDER BY reviewed_at, id");

describe("the order of a run", () => {
  it("shows a failed card as soon as it is due, before the cards that wait", async () => {
    const { engine, clock, deck } = await deckWith(20);
    const run = await engine.startRun(deck.id);
    await run.rate("again");
    const seen = [];
    for (let i = 0; i < 5; i++) {
      seen.push(run.current()!.front);
      clock.pass(20_000);
      await run.rate("easy");
    }
    // Due after 1 minute, that is after three answers of 20 s.
    expect(seen).toEqual(["f1", "f2", "f3", "f0", "f4"]);
  });

  it("leaves a card that was just seen for later in a new run", async () => {
    const { engine, clock, deck } = await deckWith(3);
    await (await engine.startRun(deck.id)).rate("good");
    clock.pass(5_000);
    const run = await engine.startRun(deck.id);
    const seen = [];
    for (let i = 0; i < 3; i++) {
      seen.push(run.current()!.front);
      await run.rate("easy");
    }
    expect(seen).toEqual(["f1", "f2", "f0"]);
  });

  it("shows another waiting learning card before the one just rated, when nothing else is left", async () => {
    const { engine, deck } = await deckWith(2);
    const run = await engine.startRun(deck.id);
    await run.rate("good"); // f0, 10 minutes
    await run.rate("again"); // f1, 1 minute: it would be first, so it waits behind f0
    expect(run.current()?.front).toBe("f0");
    await run.rate("easy");
    expect(run.current()?.front).toBe("f1");
  });

  it("keeps the card on show when it is read again, though another card came due", async () => {
    const { engine, clock, deck } = await deckWith(3);
    const run = await engine.startRun(deck.id);
    await run.rate("again");
    clock.pass(2 * MIN);
    await run.refresh();
    expect(run.current()?.front).toBe("f1");
    await run.rate("easy");
    expect(run.current()?.front).toBe("f0");
  });

  it("undoes to exactly the card and the order it had", async () => {
    const { engine, store, clock, deck } = await deckWith(5);
    const start = await schedules(store);
    const run = await engine.startRun(deck.id);
    const shown: string[] = [];
    for (const rating of ["again", "good", "again", "easy", "good", "easy"] as const) {
      shown.push(run.current()!.front);
      clock.pass(30_000);
      await run.rate(rating);
    }
    const after = run.current()!.front;
    const left = run.cardsLeft();
    const undone: string[] = [];
    for (let u = await run.undo(); u; u = await run.undo()) {
      expect(run.current()?.front).toBe(u.card?.front);
      undone.push(u.card!.front);
    }
    expect(undone).toEqual([...shown].reverse());
    expect(await schedules(store)).toEqual(start);
    expect(await reviews(store)).toEqual([]);
    clock.set(T0);
    const again: string[] = [];
    for (const rating of ["again", "good", "again", "easy", "good", "easy"] as const) {
      again.push(run.current()!.front);
      clock.pass(30_000);
      await run.rate(rating);
    }
    expect(again).toEqual(shown);
    expect([run.current()!.front, run.cardsLeft()]).toEqual([after, left]);
  });
});

describe("a write that fails", () => {
  it("keeps the Undo until it works", async () => {
    let fail = false;
    const { engine, store, deck } = await deckWith(2, (s) => ({ ...s, batch: (x) => (fail ? Promise.reject(new Error("disk")) : s.batch(x)) }));
    const start = await schedules(store);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    fail = true;
    await expect(run.undo()).rejects.toThrow("disk");
    expect(run.canUndo()).toBe(true);
    expect(run.current()?.front).toBe("f1");
    expect(run.summary().answers).toBe(1);
    fail = false;
    expect((await run.undo())?.card?.front).toBe("f0");
    expect(await schedules(store)).toEqual(start);
    expect(await reviews(store)).toEqual([]);
  });
});

describe("a run that is open during an import or a restore", () => {
  const card = { type: 2, due: 5, ivl: 10, data: '{"s":10,"d":5}' };
  const file = (extra: Partial<TestPackage> = {}) => apkg({ cards: [card, { type: 0 }], reviews: [{ id: T0 - 9 * DAY, card: 5000, ease: 3 }], ...extra });
  const open = async () => {
    const app = await testApp(T0);
    await app.engine.importApkg(await file());
    const [deck] = await app.engine.listDecks();
    return { ...app, deck, run: await app.engine.startRun(deck.id) };
  };
  /** Anki reviewed the first card after banki did. */
  const newer = () => file({ cards: [{ ...card, due: 200, mod: T0 / 1000 + 600 }, { type: 0 }], reviews: [{ id: T0 - 9 * DAY, card: 5000, ease: 3 }, { id: T0 + MIN, card: 5000, ease: 4 }] });

  it("undo after an update import takes back banki's review, not Anki's", async () => {
    const { engine, store, clock, run } = await open();
    await run.rate("again");
    clock.pass(2 * MIN);
    await engine.importApkg(await newer(), { ifHere: "update" });
    const updated = await schedules(store);
    await run.undo();
    expect(await reviews(store)).toEqual([
      { card_id: expect.any(Number), reviewed_at: T0 - 9 * DAY, rating: 3, banki: 0 },
      { card_id: expect.any(Number), reviewed_at: T0 + MIN, rating: 4, banki: 0 },
    ]);
    // Anki's schedule is newer than the rating, so it stays.
    expect(await schedules(store)).toEqual(updated);
  });

  it("does not rate over the schedule an update import brought", async () => {
    const { engine, store, clock, run } = await open();
    clock.pass(2 * MIN);
    await engine.importApkg(await newer(), { ifHere: "update" });
    const updated = await schedules(store);
    const log = await reviews(store);
    await run.rate("good");
    expect(await schedules(store)).toEqual(updated);
    expect(await reviews(store)).toEqual(log);
    expect(run.summary().answers).toBe(0);
    // The card is not due any more, so the run goes on to the next one.
    expect(run.current()?.front).toBe("f1");
  });

  /** A backup of another banki, with a card that has the same id as the first card here. */
  const otherBackup = async () => {
    const other = await deckWith(1);
    await (await other.engine.startRun(other.deck.id)).rate("easy");
    return other.engine.backup();
  };

  it("undo after a restore leaves the restored data alone", async () => {
    const { engine, store, run } = await open();
    await run.rate("easy");
    await engine.restore(await otherBackup());
    const restored = [await schedules(store), await reviews(store)];
    expect(await run.undo()).toEqual({ rating: "easy", card: null });
    expect([await schedules(store), await reviews(store)]).toEqual(restored);
    expect(run.canUndo()).toBe(false);
    expect(run.current()).toBeNull();
  });

  it("a rating after a restore leaves the restored data alone", async () => {
    const { engine, store, run } = await open();
    await engine.restore(await otherBackup());
    const restored = [await schedules(store), await reviews(store)];
    await run.rate("easy");
    expect([await schedules(store), await reviews(store)]).toEqual(restored);
    expect(run.summary().answers).toBe(0);
    expect(run.current()).toBeNull();
  });

  it("a restore of the same data does not stop Undo", async () => {
    const { engine, store, run } = await open();
    const start = await schedules(store);
    const log = await reviews(store);
    await run.rate("easy");
    await engine.restore(await engine.backup());
    expect((await run.undo())?.card?.front).toBe("f0");
    expect(await schedules(store)).toEqual(start);
    expect(await reviews(store)).toEqual(log);
  });
});
