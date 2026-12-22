import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

const setup = async () => {
  const app = await testApp(at(18, 10));
  const deck = await app.engine.createDeck("Norsk ord");
  const id = (await app.engine.addCard(deck.id, { front: "huske", back: "to remember" })).id;
  /** Rate the card, and give the next step that the button showed. */
  const rate = async (rating: "again" | "good" | "easy") => {
    const run = await app.engine.startRun(deck.id);
    const gap = run.intervals()![rating];
    await run.rate(rating);
    return gap;
  };
  return { ...app, deck, id, rate };
};

describe("the history of a card", () => {
  it("is empty for a card that was never reviewed", async () => {
    const { engine, id } = await setup();
    expect(await engine.cardHistory(id)).toEqual([]);
  });

  it("lists the ratings, newest first, each with the next step that it gave", async () => {
    const { engine, clock, id, rate } = await setup();
    const first = await rate("good");
    clock.pass(first);
    const firstAt = at(18, 10);
    const second = await rate("easy");
    const secondAt = clock.now();
    clock.set(at(30, 10));
    const third = await rate("again");
    expect(await engine.cardHistory(id)).toEqual([
      { at: clock.now(), what: "rated", rating: "again", next: { minutes: third / 60_000 } },
      { at: secondAt, what: "rated", rating: "easy", next: { days: second / 86_400_000 } },
      { at: firstAt, what: "rated", rating: "good", next: { minutes: first / 60_000 } },
    ]);
  });

  it("shows Start again, and keeps the step that the rating before it gave", async () => {
    const { engine, clock, id, rate } = await setup();
    const gap = await rate("easy");
    clock.pass(60_000);
    await engine.startAgain([id]);
    expect(await engine.cardHistory(id)).toEqual([
      { at: clock.now(), what: "restarted" },
      { at: at(18, 10), what: "rated", rating: "easy", next: { days: gap / 86_400_000 } },
    ]);
  });

  it("gives no next step where the log does not say it: rows from Anki", async () => {
    const { engine, store, id } = await setup();
    const row = (when: number, rating: number, kind: string) => store.run("INSERT INTO review (card_id, reviewed_at, rating, kind) VALUES (?, ?, ?, ?)", [id, when, rating, kind]);
    await row(1000, 3, "learn");
    await row(2000, 0, "manual");
    await row(3000, 0, "rescheduled");
    await row(4000, 0, "reset");
    await row(5000, 2, "filtered");
    expect(await engine.cardHistory(id)).toEqual([
      { at: 5000, what: "rated", rating: "hard", next: null },
      { at: 4000, what: "restarted" },
      { at: 2000, what: "byHand" },
      { at: 1000, what: "rated", rating: "good", next: null },
    ]);
  });
});
