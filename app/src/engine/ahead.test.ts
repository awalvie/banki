import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { daysAhead } from "./day";
import { createEngine } from "./engine";
import { SCHEDULE_COLUMNS } from "./review";
import { createScheduler, RATINGS, type Schedule } from "./schedule";
import type { Clock, Rating, Run } from "./engine";

const DAY = 86_400_000;
/** A local time. The day starts at 4 am local, so tests build times the same way. */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

const setup = async () => {
  const store = await memoryStore();
  let t = at(18, 10);
  const clock: Clock & { set(ms: number): void } = { now: () => t, set: (ms) => (t = ms) };
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Norsk ord");
  /** A review card due `due` days from now, with an interval of `interval` days. */
  const review = async (front: string, due = 1, interval = 10, to = deck.id) => {
    const card = await engine.addCard(to, { front, back: `${front} back` });
    await store.run("UPDATE card SET state = 'review', due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", [t + due * DAY, interval, t + (due - interval) * DAY, card.id]);
    return card.id;
  };
  return { store, clock, engine, deck, review };
};

const fronts = async (run: Run, rating: Rating = "good") => {
  const seen: string[] = [];
  for (let c = run.current(); c; c = run.current()) {
    seen.push(c.front);
    await run.rate(rating);
  }
  return seen;
};

describe("study ahead", () => {
  it("takes the review cards of tomorrow, of the deck and its sub-decks, and no other", async () => {
    const { engine, deck, review, store } = await setup();
    const sub = await engine.createDeck("Verb", deck.id);
    await review("huske");
    await review("å bo", 1, 10, sub.id);
    await review("kanskje", 2); // the day after tomorrow
    const paused = await review("vanskelig");
    await engine.setPaused([paused], true);
    const hidden = await review("selvfølgelig");
    await store.run("UPDATE card SET shows = 0 WHERE id = ?", [hidden]);
    await engine.addCard(deck.id, { front: "lett", back: "easy" }); // new
    const learning = await review("tung");
    await store.run("UPDATE card SET state = 'relearning' WHERE id = ?", [learning]);
    await store.run("UPDATE deck SET new_per_day = 0");

    expect(await engine.countAhead(deck.id)).toBeGreaterThan(0);
    expect(await fronts(await engine.studyAhead(deck.id))).toEqual(["huske", "å bo"]);
  });

  it("is only for a deck that is done for today", async () => {
    const { engine, deck, review } = await setup();
    await review("huske");
    await review("kanskje", 0);
    expect(await engine.countAhead(deck.id)).toBe(0);
    expect((await engine.studyAhead(deck.id)).current()).toBeNull();
    await fronts(await engine.startRun(deck.id));
    expect(await engine.countAhead(deck.id)).toBeGreaterThan(0);

    await engine.addCard(deck.id, { front: "lett", back: "easy" });
    expect(await engine.countAhead(deck.id)).toBe(0);
  });

  it("counts the day from 4 am", async () => {
    const { engine, deck, review, clock } = await setup();
    await review("huske", 2); // due 20 Dec, 10:00
    expect(await engine.countAhead(deck.id)).toBe(0);
    clock.set(at(19, 3)); // still the day of 18 Dec
    expect(await engine.countAhead(deck.id)).toBe(0);
    clock.set(at(19, 5));
    expect(await engine.countAhead(deck.id)).toBeGreaterThan(0);
  });

  it("leaves a card that was rated today, so a card does not come twice in a day", async () => {
    const { engine, deck } = await setup();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    const [card] = await engine.listCards(deck.id);
    await engine.studyAhead(deck.id);
    // Due tomorrow or not, it was seen today.
    expect(card.state).toBe("review");
    expect(await engine.countAhead(deck.id)).toBe(0);
  });

  it("saves a true rating: FSRS counts the days that passed, and the history row says it was early", async () => {
    const { engine, deck, review, store, clock } = await setup();
    const id = await review("huske", 1, 10);
    const [before] = await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]);
    const run = await engine.studyAhead(deck.id);
    await run.rate("good");
    const [after] = await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]);
    expect(after).toEqual((await createScheduler()).outcomes(before, clock.now(), 90).good);
    expect(after.last_review).toBe(clock.now());
    // Less to gain than on the day it was due.
    const onTime = (await createScheduler()).outcomes(before, clock.now() + DAY, 90).good;
    expect(after.stability!).toBeLessThan(onTime.stability!);
    expect(await store.all("SELECT rating, kind FROM review")).toEqual([{ rating: 3, kind: "filtered" }]);

    await run.undo();
    expect((await store.all(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]))[0]).toEqual(before);
    expect(await store.all("SELECT * FROM review")).toEqual([]);
    expect(run.current()?.front).toBe("huske");
  });

  it("an early Hard, Good or Easy never brings the card back sooner than it was due", async () => {
    const scheduler = await createScheduler();
    const now = at(18, 10);
    for (const interval of [1, 2, 3, 7, 30, 365, 3000]) {
      for (const stability of [0.01, 0.5, 1, interval / 10, interval, interval * 3]) {
        for (const difficulty of [1, 5, 10]) {
          const s: Schedule = { state: "review", due: now + DAY, stability, difficulty, reps: 3, lapses: 1, step: 0, last_review: now + DAY - Math.max(interval, 2) * DAY, modified_at: now - DAY };
          const out = scheduler.outcomes(s, now, 90);
          for (const rating of RATINGS.slice(1)) {
            expect(out[rating].state).toBe("review");
            expect(daysAhead(out[rating].due!, now)).toBeGreaterThanOrEqual(1);
          }
          expect(daysAhead(out.good.due!, now)).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it("an early Again is a lapse, and the card comes back in the run", async () => {
    const { engine, deck, review } = await setup();
    await review("huske");
    const run = await engine.studyAhead(deck.id);
    await run.rate("again");
    expect(run.current()?.state).toBe("relearning");
    await run.rate("good");
    expect(run.current()).toBeNull();
  });

  it("keeps the two cards of one note apart", async () => {
    const { engine, deck, store } = await setup();
    for (const word of ["huske", "kanskje"]) await engine.addCard(deck.id, { front: word, back: `${word} back` }, { reversed: true });
    await store.run("UPDATE card SET state = 'review', due = ?, stability = 10, difficulty = 5, last_review = ?", [at(19, 10), at(9, 10)]);
    expect(await fronts(await engine.studyAhead(deck.id))).toEqual(["huske", "kanskje", "huske back", "kanskje back"]);
  });

  it("keeps a card that changed under the run while it is still to review", async () => {
    const { engine, deck, review, store } = await setup();
    const id = await review("huske");
    const run = await engine.studyAhead(deck.id);
    await store.run("UPDATE card SET reps = 9 WHERE id = ?", [id]);
    await run.rate("good");
    expect(run.current()?.front).toBe("huske");
    expect(await store.all("SELECT * FROM review")).toEqual([]);
  });
});

describe("ratings since a time", () => {
  it("counts banki's own ratings, and an Undo takes one away", async () => {
    const { engine, deck, store, clock } = await setup();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    await engine.addCard(deck.id, { front: "kanskje", back: "maybe" });
    // A row from Anki's own history has no `before`.
    await store.run("INSERT INTO review (card_id, reviewed_at, rating, kind) SELECT MIN(id), ?, 3, 'review' FROM card", [at(18, 11)]);
    const since = clock.now();
    clock.set(since + 1000);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    await run.rate("easy");
    expect(await engine.ratingsSince(since)).toBe(2);
    await run.undo();
    expect(await engine.ratingsSince(since)).toBe(1);
    expect(await engine.ratingsSince(clock.now())).toBe(0);
  });
});
