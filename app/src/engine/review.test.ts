import { DefaultScheduler, Rating } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";
import { readApkg } from "./apkg/read-apkg";
import { daysAhead } from "./day";
import { SCHEDULE_COLUMNS } from "./review";
import { KNOWN_DAYS, knownSchedule, type Schedule } from "./schedule";
import type { Clock, Rating as Grade } from "./engine";

const MIN = 60_000;
const DAY = 86_400_000;
/** A local time. The day starts at 4 am local, so tests build times the same way. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

const setup = async (start = at(18, 10)) => {
  const store = await memoryStore();
  let t = start;
  const clock: Clock & { set(ms: number): void } = { now: () => t, set: (ms) => (t = ms) };
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
  const deck = await engine.createDeck("Norsk ord");
  const add = async (n: number, to = deck.id) => {
    for (let i = 0; i < n; i++) await engine.addCard(to, { front: `f${i}`, back: `b${i}` });
  };
  return { store, clock, engine, deck, add };
};

type Ctx = Awaited<ReturnType<typeof setup>>;

/** Rate every card the run shows, with the same rating. Returns the fronts it showed. */
const rateAll = async (run: Awaited<ReturnType<Ctx["engine"]["startRun"]>>, rating: Grade) => {
  const seen: string[] = [];
  for (let c = run.current(); c; c = run.current()) {
    seen.push(c.front);
    await run.rate(rating);
  }
  return seen;
};

const scheduleOf = (store: Ctx["store"], id: number) =>
  store.all(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]);

describe("next due", () => {
  it("is the soonest card that is not due yet", async () => {
    const { engine, deck, add } = await setup();
    expect(await engine.nextDue(deck.id)).toBeNull();
    await add(2);
    // New cards that wait come tomorrow.
    expect(await engine.nextDue(deck.id)).toBe(at(19, 4));
    await engine.setNewPerDay(deck.id, 0);
    expect(await engine.nextDue(deck.id)).toBeNull();
    await engine.setNewPerDay(deck.id, 10);
    const run = await engine.startRun(deck.id);
    await rateAll(run, "easy");
    const due = await engine.nextDue(deck.id);
    expect(due).toBeGreaterThan(at(18, 10));
  });
});

describe("a run", () => {
  it("shows new cards, then Done, and each card once when rated Easy", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    const run = await engine.startRun(deck.id);
    expect(run.cardsLeft()).toBe(3);
    expect(await rateAll(run, "easy")).toEqual(["f0", "f1", "f2"]);
    expect(run.current()).toBeNull();
    expect(run.cardsLeft()).toBe(0);
  });

  it("has nothing to show for a deck with nothing due", async () => {
    const { engine, deck } = await setup();
    const run = await engine.startRun(deck.id);
    expect(run.current()).toBeNull();
    expect(run.cardsLeft()).toBe(0);
    expect(run.intervals()).toBeNull();
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.startRun(99)).rejects.toThrow(/no deck/i);
  });

  it("gives the four next intervals from ts-fsrs, pinned to FSRS-6", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(1);
    const oracle = await DefaultScheduler({ version: "FSRS-6" });
    const now = new Date(clock.now());
    const expected = [...oracle.preview({ card: oracle.newCard({ now }), now })].map((p) => p.card.dueAt.getTime() - now.getTime());
    const run = await engine.startRun(deck.id);
    expect(run.intervals()).toEqual({ again: expected[0], hard: expected[1], good: expected[2], easy: expected[3] });
    expect(run.intervals()?.again).toBe(MIN);
    expect(run.intervals()?.good).toBe(10 * MIN);
  });

  it("keeps matching ts-fsrs on a review card", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(1);
    const oracle = await DefaultScheduler({ version: "FSRS-6" });
    const first = new Date(clock.now());
    const done = oracle.review({ card: oracle.newCard({ now: first }), grade: Rating.Easy, now: first }).card;
    await (await engine.startRun(deck.id)).rate("easy");
    const later = new Date(done.dueAt.getTime());
    clock.set(later.getTime());
    const expected = [...oracle.preview({ card: done, now: later })].map((p) => p.card.dueAt.getTime() - later.getTime());
    const run = await engine.startRun(deck.id);
    expect(run.intervals()).toEqual({ again: expected[0], hard: expected[1], good: expected[2], easy: expected[3] });
  });

  it("saves a rating at once, with the old state", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    const card = run.current()!;
    await run.rate("good");
    // A new engine on the same store sees it: nothing waits for the end of the run.
    const again = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) });
    expect(await again.getCard(card.id)).toMatchObject({ state: "learning", due: clock.now() + 10 * MIN });
    const [log] = await store.all<{ rating: number; kind: string; reviewed_at: number; before: string }>("SELECT * FROM review");
    expect(log).toMatchObject({ rating: 3, kind: "learn", reviewed_at: clock.now() });
    expect(JSON.parse(log.before)).toMatchObject({ state: "new", due: null, stability: null, reps: 0 });
  });

  it("brings a card back after Again, and ends when it is learned", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await run.rate("again");
    expect(run.current()?.front).toBe("f1");
    expect(run.cardsLeft()).toBe(2);
    await run.rate("easy");
    expect(run.current()?.front).toBe("f0");
    await run.rate("easy");
    expect(run.current()).toBeNull();
  });

  it("undoes back to the start of the run, with the exact old state", async () => {
    const { engine, store, deck, add } = await setup();
    await add(3);
    const ids = (await engine.listCards(deck.id)).map((c) => c.id);
    const start = await Promise.all(ids.map((id) => scheduleOf(store, id)));
    const run = await engine.startRun(deck.id);
    expect(run.canUndo()).toBe(false);
    expect(await run.undo()).toBeNull();
    await run.rate("good");
    await run.rate("again");
    await run.rate("easy");
    // Only learning cards are left: the one due soonest comes first.
    expect(run.current()?.front).toBe("f1");
    const back: string[] = [];
    for (let u = await run.undo(); u; u = await run.undo()) back.push(`${u.rating} ${u.card?.front}`);
    expect(back).toEqual(["easy f2", "again f1", "good f0"]);
    expect(await Promise.all(ids.map((id) => scheduleOf(store, id)))).toEqual(start);
    expect(await store.all("SELECT * FROM review")).toEqual([]);
    expect(run.current()?.front).toBe("f0");
    expect(run.cardsLeft()).toBe(3);
    expect(run.canUndo()).toBe(false);
  });

  it("undoes the last rating of a finished run", async () => {
    const { engine, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    expect(run.current()).toBeNull();
    expect((await run.undo())?.card?.front).toBe("f0");
    expect(run.current()?.front).toBe("f0");
  });

  it("skips a card without a rating, and the card stays due", async () => {
    const { engine, store, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await run.skip();
    expect(run.current()?.front).toBe("f1");
    expect(run.cardsLeft()).toBe(1);
    expect(await store.all("SELECT * FROM review")).toEqual([]);
    expect((await engine.listDecks())[0].new).toBe(2);
    await run.skip();
    expect(run.summary()).toMatchObject({ cards: 0, answers: 0, skipped: 2 });
    expect(run.current()).toBeNull();
  });

  it("counts the cards rated and the time spent, and undo takes them back", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(3);
    const run = await engine.startRun(deck.id);
    clock.set(clock.now() + 5_000);
    await run.rate("easy");
    clock.set(clock.now() + 7_000);
    await run.rate("easy");
    expect(run.summary()).toEqual({ cards: 2, answers: 2, ms: 12_000, skipped: 0 });
    await run.undo();
    expect(run.summary()).toEqual({ cards: 1, answers: 1, ms: 5_000, skipped: 0 });
  });

  it("caps the time on one card at a minute", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    clock.set(clock.now() + 30 * MIN);
    await run.rate("easy");
    expect(run.summary()).toEqual({ cards: 1, answers: 1, ms: MIN, skipped: 0 });
  });

  it("counts a card once however often it comes back, and each answer", async () => {
    const { engine, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    await run.rate("again");
    await run.rate("again");
    await run.rate("easy");
    expect(run.summary()).toMatchObject({ cards: 1, answers: 3 });
  });

  // Review reads the card again when it opens. A key pressed in that moment was lost.
  it("saves a rating that comes while the card is read again", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await Promise.all([run.refresh(), run.rate("easy"), run.rate("easy")]);
    expect(run.summary().answers).toBe(1);
    expect(run.current()?.front).toBe("f1");
  });

  it("does not rate a card that the reading took away", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await engine.setPaused([run.current()!.id], true);
    await Promise.all([run.refresh(), run.rate("easy")]);
    expect(run.summary().answers).toBe(0);
    expect(run.current()?.front).toBe("f1");
  });

  it("does nothing when a rating comes while another is saving", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    const run = await engine.startRun(deck.id);
    await Promise.all([run.rate("easy"), run.rate("easy"), run.rate("easy")]);
    expect(run.summary().answers).toBe(1);
    expect(run.cardsLeft()).toBe(2);
  });

  it("rates a cloze card", async () => {
    const { engine, store, deck, add } = await setup();
    await add(1);
    await store.run("UPDATE note SET kind = 'cloze', fields = ? WHERE id = (SELECT MIN(id) FROM note)", [JSON.stringify(["A {{c1::cat}}", ""])]);
    const run = await engine.startRun(deck.id);
    expect(run.current()?.kind).toBe("cloze");
    expect(run.intervals()).not.toBeNull();
    await run.rate("good");
    expect(run.summary().answers).toBe(1);
    expect(await store.all("SELECT rating FROM review")).toEqual([{ rating: 3 }]);
  });

  it("never rates or gives intervals for a card it cannot show", async () => {
    const { engine, store, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    // The queue leaves such cards out. One that stops being shown in the middle of a run is the safety net.
    await store.run("UPDATE note SET kind = 'other' WHERE id = (SELECT MIN(id) FROM note)");
    await run.refresh();
    expect(run.current()?.kind).toBe("other");
    expect(run.intervals()).toBeNull();
    await expect(run.rate("good")).rejects.toThrow(/cannot show/i);
    expect(await store.all("SELECT * FROM review")).toEqual([]);
    await run.skip();
    expect(run.current()?.front).toBe("f1");
  });

  it("undoes a rating whose card was deleted since, and says so", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    const first = run.current()!;
    await run.rate("easy");
    await engine.deleteCard(first.id);
    const undone = await run.undo();
    expect(undone).toEqual({ rating: "easy", card: null });
    expect(run.current()?.front).toBe("f1");
    expect(run.cardsLeft()).toBe(1);
    expect(run.canUndo()).toBe(false);
  });

  it("undoes a rating when the card on show was deleted", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    await engine.deleteCard(run.current()!.id);
    expect((await run.undo())?.card?.front).toBe("f0");
    expect(run.current()?.front).toBe("f0");
  });

  it("shows the interval it saves, even when time passed after the card was shown", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(1);
    await (await engine.startRun(deck.id)).rate("easy");
    clock.set(clock.now() + 8 * DAY);
    const run = await engine.startRun(deck.id);
    clock.set(clock.now() + 3 * DAY + 5 * 3_600_000);
    const shown = run.intervals()!;
    await run.rate("good");
    const [row] = await store.all<{ due: number }>("SELECT due FROM card");
    expect(row.due - clock.now()).toBe(shown.good);
  });

  it("follows an edit, and drops a card that was deleted", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    await engine.editCard(run.current()!.id, { front: "changed", back: "b" });
    await run.refresh();
    expect(run.current()?.front).toBe("changed");
    await engine.deleteCard(run.current()!.id);
    await run.refresh();
    expect(run.current()?.front).toBe("f1");
    expect(run.cardsLeft()).toBe(1);
  });
});

describe("what is due", () => {
  it("counts review cards due today and learning cards due soon, not later ones", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(3);
    const run = await engine.startRun(deck.id);
    await run.rate("easy"); // review, due in days
    await run.rate("good"); // learning, due in 10 minutes
    await run.rate("easy");
    expect((await engine.listDecks())[0]).toMatchObject({ due: 1, new: 0 });
    clock.set(clock.now() + 12 * DAY);
    expect((await engine.listDecks())[0].due).toBe(3);
  });

  it("keeps suspended cards out of the counts and the run", async () => {
    const { engine, store, deck, add } = await setup();
    await add(3);
    await store.run("UPDATE card SET suspended = 1 WHERE id = (SELECT MIN(id) FROM card)");
    expect((await engine.listDecks())[0].new).toBe(2);
    const run = await engine.startRun(deck.id);
    expect(await rateAll(run, "easy")).toEqual(["f1", "f2"]);
  });

  it("counts a card due before the next 4 am as due today", async () => {
    const { engine, store, clock, deck, add } = await setup(at(18, 23));
    await add(2);
    await (await engine.startRun(deck.id)).rate("easy");
    await store.run("UPDATE card SET due = ? WHERE state = 'review'", [at(19, 2)]);
    expect((await engine.listDecks())[0].due).toBe(1);
    await store.run("UPDATE card SET due = ? WHERE state = 'review'", [at(19, 5)]);
    expect((await engine.listDecks())[0].due).toBe(0);
    clock.set(at(19, 3, 59));
    expect((await engine.listDecks())[0].due).toBe(0);
    clock.set(at(19, 4));
    expect((await engine.listDecks())[0].due).toBe(1);
  });

  it("gives learning cards, then review cards oldest first, then new cards", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(4);
    const first = await engine.startRun(deck.id);
    await first.rate("easy"); // f0, review
    clock.set(clock.now() + 1 * DAY);
    await first.rate("easy"); // f1, review, due a day after f0
    await first.rate("good"); // f2, learning
    await first.skip(); // f3 stays new
    await store.run("UPDATE card SET due = ? WHERE state = 'review'", [clock.now() - 2 * DAY]);
    await store.run("UPDATE card SET due = ? WHERE state = 'review' AND id = (SELECT MAX(id) FROM card WHERE state = 'review')", [clock.now() - 3 * DAY]);
    clock.set(clock.now() + 20 * MIN);
    const run = await engine.startRun(deck.id);
    expect(await rateAll(run, "easy")).toEqual(["f2", "f1", "f0", "f3"]);
  });
});

describe("cards that came from an import", () => {
  it("keeps reps and lapses of a card with no memory state", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(1);
    await store.run("UPDATE card SET state = 'review', due = ?, stability = NULL, difficulty = NULL, reps = 5, lapses = 2", [clock.now() - DAY]);
    const run = await engine.startRun(deck.id);
    await run.rate("good");
    const [row] = await store.all<{ reps: number; lapses: number }>("SELECT reps, lapses FROM card");
    expect(row).toEqual({ reps: 6, lapses: 2 });
  });

  it("runs a learning card with step 0 and no memory state", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(1);
    await store.run("UPDATE card SET state = 'learning', due = ?, step = 0, stability = NULL, difficulty = NULL", [clock.now() - MIN]);
    const run = await engine.startRun(deck.id);
    expect(run.current()?.front).toBe("f0");
    expect(run.intervals()?.again).toBe(MIN);
    await run.rate("good");
    expect((await engine.getCard(run.current()?.id ?? 1))?.state).toBe("learning");
  });

  it("runs a learning card with step 0 and a memory state", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(1);
    await store.run("UPDATE card SET state = 'learning', due = ?, step = 0, stability = 1.5, difficulty = 5, reps = 2, last_review = ?", [clock.now(), clock.now() - 5 * MIN]);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    expect(run.current()).toBeNull();
  });
});

describe("new cards a day", () => {
  it("lets in at most the deck's limit", async () => {
    const { engine, deck, add } = await setup();
    await add(12);
    expect((await engine.listDecks())[0]).toMatchObject({ new: 10, newAvailable: 12 });
    const run = await engine.startRun(deck.id);
    expect(run.cardsLeft()).toBe(10);
  });

  it("counts the new cards already introduced today", async () => {
    const { engine, deck, add } = await setup();
    await add(12);
    const first = await engine.startRun(deck.id);
    for (let i = 0; i < 4; i++) await first.rate("easy");
    expect((await engine.listDecks())[0]).toMatchObject({ new: 6, newAvailable: 8 });
    expect((await engine.startRun(deck.id)).cardsLeft()).toBe(6);
  });

  it("counts a new card once, however often it is rated", async () => {
    const { engine, deck, add } = await setup();
    await add(8);
    await engine.setNewPerDay(deck.id, 5);
    const run = await engine.startRun(deck.id);
    await run.rate("again");
    for (let i = 0; i < 4; i++) await run.skip();
    expect(run.current()?.front).toBe("f0");
    await run.rate("again");
    await run.rate("again");
    expect((await engine.listDecks())[0].new).toBe(4);
  });

  it("gives the card back to the limit when a rating is undone", async () => {
    const { engine, deck, add } = await setup();
    await add(12);
    const run = await engine.startRun(deck.id);
    await run.rate("easy");
    await run.undo();
    expect((await engine.listDecks())[0].new).toBe(10);
  });

  it("starts a new day at 4 am local time", async () => {
    const { engine, clock, deck, add } = await setup(at(18, 22));
    await add(12);
    const run = await engine.startRun(deck.id);
    for (let i = 0; i < 10; i++) await run.rate("easy");
    clock.set(at(19, 3, 59));
    expect((await engine.listDecks())[0].new).toBe(0);
    clock.set(at(19, 4));
    expect((await engine.listDecks())[0].new).toBe(2);
    clock.set(at(19, 23));
    expect((await engine.listDecks())[0].new).toBe(2);
  });

  it("respects a limit of 0", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    await engine.setNewPerDay(deck.id, 0);
    expect((await engine.listDecks())[0]).toMatchObject({ new: 0, newAvailable: 3 });
    expect((await engine.startRun(deck.id)).current()).toBeNull();
  });

  it("studies more: n new cards past the limit", async () => {
    const { engine, deck, add } = await setup();
    await add(14);
    await engine.setNewPerDay(deck.id, 2);
    const first = await engine.startRun(deck.id);
    await rateAll(first, "easy");
    expect((await engine.listDecks())[0]).toMatchObject({ new: 0, newAvailable: 12 });
    const more = await engine.studyMore(deck.id, 10);
    expect(more.cardsLeft()).toBe(10);
    expect(await rateAll(more, "easy")).toHaveLength(10);
    expect((await engine.listDecks())[0].newAvailable).toBe(2);
  });

  it("studies more only from the cards that are left", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    expect((await engine.studyMore(deck.id, 10)).cardsLeft()).toBe(3);
  });
});

describe("a run on a parent deck", () => {
  /** "Norsk" with the sub-decks "Verb" and "Ord". */
  const parent = async () => {
    const ctx = await setup();
    const { engine, store, add } = ctx;
    const norsk = await engine.createDeck("Norsk");
    const verb = await engine.createDeck("Verb");
    const ord = await engine.createDeck("Ord");
    await store.run("UPDATE deck SET parent_id = ? WHERE id IN (?, ?)", [norsk.id, verb.id, ord.id]);
    return { ...ctx, norsk, verb, ord, add };
  };

  it("takes cards from every sub-deck, each deck's own cards", async () => {
    const { engine, norsk, verb, ord, add } = await parent();
    await engine.addCard(norsk.id, { front: "own", back: "b" });
    await add(2, verb.id);
    await add(1, ord.id);
    const run = await engine.startRun(norsk.id);
    expect(run.deckId).toBe(norsk.id);
    expect(run.cardsLeft()).toBe(4);
  });

  it("lets each sub-deck bring in as many new cards as its own limit", async () => {
    const { engine, norsk, verb, ord, add } = await parent();
    await add(5, verb.id);
    await add(5, ord.id);
    await engine.setNewPerDay(verb.id, 2);
    await engine.setNewPerDay(ord.id, 3);
    const run = await engine.startRun(norsk.id);
    expect(run.cardsLeft()).toBe(5);
    expect((await engine.listDecks()).find((d) => d.id === norsk.id)!.new).toBe(5);
  });

  it("counts a new card rated today against its own deck's limit", async () => {
    const { engine, norsk, verb, ord, add } = await parent();
    await add(3, verb.id);
    await add(3, ord.id);
    await engine.setNewPerDay(verb.id, 1);
    await engine.setNewPerDay(ord.id, 1);
    await rateAll(await engine.startRun(norsk.id), "easy");
    expect((await engine.startRun(norsk.id)).cardsLeft()).toBe(0);
    expect((await engine.listDecks()).find((d) => d.id === norsk.id)!.new).toBe(0);
  });

  it("shows the cards that are due before the new ones, from all sub-decks", async () => {
    const { engine, clock, norsk, verb, ord, add } = await parent();
    await add(1, verb.id);
    await rateAll(await engine.startRun(verb.id), "easy");
    await add(1, ord.id);
    clock.set(clock.now() + 30 * DAY);
    const run = await engine.startRun(norsk.id);
    expect(await rateAll(run, "easy")).toEqual(["f0", "f0"]);
  });

  it("studies more of the new cards of every sub-deck, past the limit", async () => {
    const { engine, norsk, verb, ord, add } = await parent();
    await add(3, verb.id);
    await add(3, ord.id);
    await engine.setNewPerDay(verb.id, 0);
    await engine.setNewPerDay(ord.id, 0);
    expect((await engine.startRun(norsk.id)).cardsLeft()).toBe(0);
    expect((await engine.studyMore(norsk.id, 4)).cardsLeft()).toBe(4);
  });

  it("leaves out a deleted sub-deck", async () => {
    const { engine, norsk, verb, ord, add } = await parent();
    await add(2, verb.id);
    await add(2, ord.id);
    await engine.deleteDeck(verb.id);
    expect((await engine.startRun(norsk.id)).cardsLeft()).toBe(2);
  });
});

describe("the Decks row and Study agree", () => {
  const flat = (nodes: Awaited<ReturnType<Ctx["engine"]["listDecks"]>>): typeof nodes => nodes.flatMap((n) => [n, ...flat(n.children)]);
  const agree = async ({ engine }: Ctx, id: number) => {
    const row = flat(await engine.listDecks()).find((d) => d.id === id)!;
    const run = await engine.startRun(id);
    expect(run.cardsLeft()).toBe(row.due + row.new);
    return row;
  };

  it("fresh cards", async () => {
    const ctx = await setup();
    await ctx.add(25);
    expect((await agree(ctx, ctx.deck.id)).new).toBe(10);
  });

  it("after the day's new cards were introduced", async () => {
    const ctx = await setup();
    await ctx.add(25);
    await rateAll(await ctx.engine.startRun(ctx.deck.id), "easy");
    expect((await agree(ctx, ctx.deck.id)).new).toBe(0);
  });

  it("a parent whose sub-decks hold the new cards", async () => {
    const ctx = await setup();
    const sub = await ctx.engine.createDeck("Verb");
    const sub2 = await ctx.engine.createDeck("Noun");
    await ctx.store.run("UPDATE deck SET parent_id = ? WHERE id = ?", [ctx.deck.id, sub.id]);
    await ctx.store.run("UPDATE deck SET parent_id = ? WHERE id = ?", [sub.id, sub2.id]);
    await ctx.add(15, sub.id);
    await ctx.add(4, sub2.id);
    expect((await agree(ctx, ctx.deck.id)).new).toBe(14);
    await agree(ctx, sub.id);
  });
});

describe("putBack", () => {
  it("brings back a card that a pause or a delete took out of the run, and only that", async () => {
    const { engine, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    const first = run.current()!;
    await engine.setPaused([first.id], true);
    await run.refresh();
    await run.putBack();
    expect(run.cardsLeft()).toBe(1);
    await engine.setPaused([first.id], false);
    await run.putBack();
    expect(run.cardsLeft()).toBe(2);
    expect(run.current()!.id).toBe(first.id);

    const deleted = await engine.deleteCard(first.id);
    await run.refresh();
    await deleted.undo();
    await run.putBack();
    await run.putBack();
    expect(run.cardsLeft()).toBe(2);
    expect(run.current()!.front).toBe("f0");
  });

  it("does not add a card twice after Undo of its rating", async () => {
    const { engine, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    const { id } = run.current()!;
    await run.rate("again");
    await engine.setPaused([id], true);
    await run.refresh();
    await run.undo();
    await engine.setPaused([id], false);
    await run.putBack();
    expect(run.cardsLeft()).toBe(1);
  });
});

describe("a card that is known already", () => {
  it("leaves the run with no rating, and comes back after 180 days", async () => {
    const { engine, store, clock, deck, add } = await setup();
    await add(2);
    const run = await engine.startRun(deck.id);
    const { id } = run.current()!;
    await run.know();
    expect(run.current()?.front).toBe("f1");
    expect(run.cardsLeft()).toBe(1);
    expect(run.summary()).toMatchObject({ cards: 0, answers: 0, ms: 0 });
    const card = (await engine.getCard(id))!;
    expect(card.state).toBe("review");
    expect(daysAhead(card.due!, clock.now())).toBe(KNOWN_DAYS);
    expect(await store.all("SELECT rating, kind FROM review")).toEqual([{ rating: 0, kind: "known" }]);
    expect((await engine.progress()).stages).toMatchObject({ new: 1, long: 1 });
    expect(await engine.cardHistory(id)).toEqual([{ at: clock.now(), what: "known" }]);
  });

  it("takes no place of today's new cards", async () => {
    const { engine, deck, add } = await setup();
    await add(4);
    await engine.setNewPerDay(deck.id, 2);
    await (await engine.startRun(deck.id)).know();
    expect((await engine.startRun(deck.id)).cardsLeft()).toBe(2);
  });

  it("brings in the next new card for each one that is known, until the day's number is learned", async () => {
    const { engine, clock, deck, add } = await setup();
    await add(5);
    await engine.setNewPerDay(deck.id, 2);
    const run = await engine.startRun(deck.id);
    await run.know(); // f0, and f2 comes in
    expect([run.current()?.front, run.cardsLeft()]).toEqual(["f1", 2]);
    await run.know(); // f1, and f3 comes in
    expect(await rateAll(run, "easy")).toEqual(["f2", "f3"]);
    // f4 waits for tomorrow, and Done says so.
    expect((await engine.startRun(deck.id)).cardsLeft()).toBe(0);
    expect(daysAhead((await engine.nextDue(deck.id))!, clock.now())).toBe(1);
  });

  it("takes the card that came in out again with Undo, and brings in no card that was skipped", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    await engine.setNewPerDay(deck.id, 2);
    const run = await engine.startRun(deck.id);
    await run.know();
    await run.undo();
    expect([run.current()?.front, run.cardsLeft()]).toEqual(["f0", 2]);
    await run.skip();
    await run.know(); // f1: f2 comes in, not f0
    expect([run.current()?.front, run.cardsLeft()]).toEqual(["f2", 1]);
    await run.know();
    expect(run.current()).toBeNull();
  });

  it("brings in no card in a run of chosen cards", async () => {
    const { engine, deck, add } = await setup();
    await add(3);
    const run = await engine.studyThese(deck.id, "f0", {});
    await run.know();
    expect(run.current()).toBeNull();
  });

  it("goes back exactly with Undo", async () => {
    const { engine, store, deck, add } = await setup();
    await add(1);
    const run = await engine.startRun(deck.id);
    const { id } = run.current()!;
    const before = await scheduleOf(store, id);
    await run.know();
    expect(run.current()).toBeNull();
    expect(await run.undo()).toMatchObject({ rating: "known", card: { id } });
    expect(run.current()?.id).toBe(id);
    expect(await scheduleOf(store, id)).toEqual(before);
    expect(await store.all("SELECT 1 FROM review")).toEqual([]);
  });

  it("never brings a card back sooner than it was due, or with a weaker memory", () => {
    const now = at(18, 10);
    const far: Schedule = { state: "review", due: now + 400 * DAY, stability: 500, difficulty: 3, reps: 9, lapses: 1, step: 0, last_review: now - DAY, modified_at: now - DAY };
    expect(knownSchedule(far, now)).toEqual({ ...far, last_review: now, modified_at: now });
  });

  it("goes to Anki as a review card with that interval, and as a change by hand", async () => {
    const { engine, deck, add } = await setup();
    await add(1);
    await (await engine.startRun(deck.id)).know();
    const out = await readApkg(await engine.exportApkg(deck.id), { openStore: openFile });
    expect(out.cards[0]).toMatchObject({ state: "review", interval: KNOWN_DAYS });
    expect(out.reviews.map((r) => [r.kind, r.rating, r.factor > 0])).toEqual([["manual", 0, true]]);
  });
});
