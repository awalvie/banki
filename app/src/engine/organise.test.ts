import { describe, expect, it } from "vitest";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { daysAhead } from "./day";
import { createEngine, type CardFilter } from "./engine";
import { parseTags } from "./organise";
import { SCHEDULE_COLUMNS } from "./review";
import type { Schedule } from "./schedule";
import type { Clock, Run } from "./engine";

const DAY = 86_400_000;
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

const setup = async () => {
  const store = await memoryStore();
  let t = at(18, 10);
  const clock: Clock & { set(ms: number): void } = { now: () => t, set: (ms) => (t = ms) };
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store, clock) });
  const deck = await engine.createDeck("Norsk ord");
  const add = async (front: string, tags: string[] = [], to = deck.id) => (await engine.addCard(to, { front, back: `${front} back` }, { tags })).id;
  /** A review card due `due` days from now, last reviewed `ago` days back. */
  const review = async (front: string, due: number, ago = 10, stability = 10) => {
    const id = await add(front);
    await store.run("UPDATE card SET state = 'review', due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", [t + due * DAY, stability, t - ago * DAY, id]);
    return id;
  };
  const schedule = async (id: number) => (await store.all<Schedule>(`SELECT ${SCHEDULE_COLUMNS} FROM card WHERE id = ?`, [id]))[0];
  const flags = async (id: number) => (await store.all<{ flags: number }>("SELECT flags FROM card WHERE id = ?", [id]))[0].flags;
  const fronts = async (filter: CardFilter, query = "") => (await engine.listCards(deck.id, query, filter)).map((c) => c.front);
  return { store, clock, engine, deck, add, review, schedule, flags, fronts };
};

const drain = async (run: Run) => {
  const seen: string[] = [];
  for (let c = run.current(); c; c = run.current()) {
    seen.push(c.front);
    await run.rate("easy");
  }
  return seen;
};

describe("stars", () => {
  it("is Anki's card flag: any flag is a star, a new star is one flag, unstar is none, and Undo gives the old number back", async () => {
    const { engine, store, add, flags } = await setup();
    const plain = await add("huske");
    const purple = await add("kanskje");
    await store.run("UPDATE card SET flags = 7 WHERE id = ?", [purple]);
    expect((await engine.getCard(purple))!.starred).toBe(true);
    expect((await engine.getCard(plain))!.starred).toBe(false);

    const starred = await engine.setStarred([plain, purple], true);
    expect(starred.ids).toEqual([plain]);
    expect([await flags(plain), await flags(purple)]).toEqual([2, 7]);
    await starred.undo();
    expect([await flags(plain), await flags(purple)]).toEqual([0, 7]);

    const off = await engine.setStarred([plain, purple], false);
    expect(off.ids).toEqual([purple]);
    expect(await flags(purple)).toBe(0);
    await off.undo();
    expect(await flags(purple)).toBe(7);
  });

  it("does not date the progress, and is a change to back up", async () => {
    const { engine, add, store } = await setup();
    const id = await add("huske");
    let changes = 0;
    engine.onContentChange(() => changes++);
    await (await engine.setStarred([id], true)).undo();
    expect(changes).toBe(2);
    expect(await store.all("SELECT modified_at FROM card")).toEqual([{ modified_at: null }]);
  });
});

describe("tags", () => {
  it("reads tags as Anki does: spaces part them, `::` makes levels, one spelling each, in order", () => {
    expect(parseTags("  verb\u3000Norsk::verb\tnorsk::VERB ")).toEqual(["Norsk::verb", "verb"]);
    expect(parseTags("foo:: :: bar::")).toEqual(["bar::blank", "blank::blank", "foo::blank"]);
    expect(parseTags("a\u0007b")).toEqual(["ab"]);
    expect(parseTags("   ")).toEqual([]);
  });

  it("edits the tags of the note, so both cards of a two-way note get them, and dates the note", async () => {
    const { engine, deck, store, clock } = await setup();
    const card = await engine.addCard(deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    clock.set(at(19, 10));
    const edited = await engine.editCard(card.id, { tags: ["verb", "norsk::a1"] });
    expect(edited.tags).toEqual(["norsk::a1", "verb"]);
    expect((await engine.listCards(deck.id)).map((c) => c.tags)).toEqual([edited.tags, edited.tags]);
    expect(await store.all("SELECT mod FROM note")).toEqual([{ mod: at(19, 10) }]);
    // The same tags are not an edit.
    clock.set(at(20, 10));
    await engine.editCard(card.id, { tags: ["Verb", "norsk::a1"] });
    expect(await store.all("SELECT mod FROM note")).toEqual([{ mod: at(19, 10) }]);
  });

  it("takes the spelling that a tag has already", async () => {
    const { engine, add } = await setup();
    await add("huske", ["Verb"]);
    const id = await add("kanskje");
    expect((await engine.editCard(id, { tags: ["verb"] })).tags).toEqual(["Verb"]);
  });

  it("can tag a card that banki cannot edit", async () => {
    const { engine, add, store } = await setup();
    const id = await add("huske");
    await store.run("UPDATE note SET kind = 'cloze', fields = ?", [JSON.stringify(["{{c1::huske}}", ""])]);
    expect((await engine.editCard(id, { tags: ["verb"] })).tags).toEqual(["verb"]);
  });
});

describe("tags on many cards", () => {
  it("adds and removes tags, in one write that Undo takes back", async () => {
    const { engine, deck, add, store, clock } = await setup();
    const a = await add("huske", ["verb"]);
    const b = await add("kanskje");
    await add("tung", ["verb"]);
    clock.set(at(19, 10));

    expect(await engine.tagsOf([a, b])).toEqual({ tags: ["verb"], others: 0 });
    const added = await engine.changeTags([a, b], { add: ["Norsk", "VERB"] });
    expect(added.count).toBe(2);
    expect((await engine.listCards(deck.id)).map((c) => c.tags)).toEqual([["Norsk", "verb"], ["Norsk", "verb"], ["verb"]]);
    expect(await store.all("SELECT COUNT(*) AS n FROM note WHERE mod = ?", [at(19, 10)])).toEqual([{ n: 2 }]);
    await added.undo();
    expect((await engine.listCards(deck.id)).map((c) => c.tags)).toEqual([["verb"], [], ["verb"]]);
    expect(await store.all("SELECT COUNT(*) AS n FROM note WHERE mod = ?", [at(19, 10)])).toEqual([{ n: 0 }]);

    const removed = await engine.changeTags([a, b], { remove: ["Verb"] });
    expect(removed.count).toBe(1);
    expect((await engine.listCards(deck.id)).map((c) => c.tags)).toEqual([[], [], ["verb"]]);
    await removed.undo();
    expect((await engine.getCard(a))!.tags).toEqual(["verb"]);
  });

  it("says how many other cards share the notes, since tags belong to the note", async () => {
    const { engine, deck } = await setup();
    const card = await engine.addCard(deck.id, { front: "huske", back: "to remember" }, { reversed: true });
    expect((await engine.tagsOf([card.id])).others).toBe(1);
    expect((await engine.tagsOf(await engine.cardIds(deck.id))).others).toBe(0);
    await engine.changeTags([card.id], { add: ["verb"] });
    expect((await engine.listCards(deck.id)).map((c) => c.tags)).toEqual([["verb"], ["verb"]]);
  });
});

describe("filters", () => {
  it("counts and lists starred, often forgotten, paused and tagged cards, which all agree", async () => {
    const { engine, deck, add, store, fronts } = await setup();
    const sub = await engine.createDeck("Verb", deck.id);
    const huske = await add("huske", ["norsk::verb"]);
    const kanskje = await add("kanskje", ["Norsk"]);
    const tung = await add("tung", ["norskere"]);
    await add("å bo", ["NORSK::verb"], sub.id);
    await engine.setStarred([huske, kanskje], true);
    await store.run("UPDATE card SET lapses = 8 WHERE id IN (?, ?)", [huske, tung]);
    await store.run("UPDATE card SET lapses = 7 WHERE id = ?", [kanskje]);
    await engine.setPaused([tung], true);

    expect(await engine.deckFilters(deck.id)).toEqual({
      starred: 2,
      forgotten: 2,
      paused: 1,
      tags: [{ name: expect.stringMatching(/^norsk$/i), cards: 3 }, { name: "norsk::verb", cards: 2 }, { name: "norskere", cards: 1 }],
    });
    for (const [filter, query, want] of [
      [{ starred: true }, "", ["huske", "kanskje"]],
      [{ forgotten: true }, "", ["huske", "tung"]],
      [{ tag: "norsk" }, "", ["huske", "kanskje", "å bo"]],
      [{ tag: "Norsk::Verb" }, "", ["huske", "å bo"]],
      [{ starred: true, forgotten: true }, "", ["huske"]],
      [{ tag: "norsk" }, "bo", ["å bo"]],
      [{ tag: "gone" }, "", []],
    ] as const) {
      expect(await fronts(filter, query)).toEqual(want);
      expect(await engine.countCards(deck.id, query, filter)).toBe(want.length);
      expect((await engine.cardIds(deck.id, query, filter)).length).toBe(want.length);
    }
  });

  it("has nothing to offer in a plain deck", async () => {
    const { engine, deck, add } = await setup();
    await add("huske");
    expect(await engine.deckFilters(deck.id)).toEqual({ starred: 0, forgotten: 0, paused: 0, tags: [] });
  });
});

describe("study these", () => {
  it("is a run of the shown cards that banki can show and that are not paused, due or not, new ones past the limit", async () => {
    const { engine, deck, add, review, store } = await setup();
    await review("huske", 0);
    await review("kanskje", 30);
    const paused = await review("tung", 0);
    await engine.setPaused([paused], true);
    const hidden = await add("selvfølgelig");
    await store.run("UPDATE card SET shows = 0 WHERE id = ?", [hidden]);
    await add("lett");
    await add("vanskelig");
    await store.run("UPDATE deck SET new_per_day = 1");
    const all = await engine.cardIds(deck.id);
    await engine.setStarred(all.slice(0, -1), true);

    expect(await engine.countThese(deck.id, "", { starred: true })).toBe(3);
    const run = await engine.studyThese(deck.id, "", { starred: true });
    expect(run.picked).toBe(true);
    expect(await drain(run)).toEqual(["huske", "kanskje", "lett"]);
    // The new card of the run used today's one new card.
    expect((await engine.listDecks())[0].new).toBe(0);
    expect(await engine.countThese(deck.id, "kan", {})).toBe(1);
  });

  it("a due card is rated as in any run", async () => {
    const { engine, deck, review, schedule } = await setup();
    const id = await review("huske", -20, 30);
    const want = await (await engine.startRun(deck.id)).intervals();
    const run = await engine.studyThese(deck.id, "", {});
    expect(run.intervals()).toEqual(want);
    await run.rate("hard");
    expect(daysAhead((await schedule(id)).due!, at(18, 10))).toBe(want!.hard / DAY);
  });

  it("Hard, Good and Easy never bring back a card that is not due sooner than it was", async () => {
    for (const rating of ["hard", "good", "easy"] as const) {
      // An interval far longer than the memory, as after a date set by hand in Anki.
      const { engine, deck, review, schedule, store, clock } = await setup();
      const id = await review("huske", 100, 2, 3);
      const before = await schedule(id);
      const run = await engine.studyThese(deck.id, "", {});
      expect(run.intervals()![rating]).toBe(100 * DAY);
      await run.rate(rating);
      const after = await schedule(id);
      expect(after.due).toBe(before.due);
      // The answer still counts: FSRS has the new memory.
      expect(after.last_review).toBe(clock.now());
      expect(after.stability).not.toBe(before.stability);
      expect(await store.all("SELECT kind FROM review")).toEqual([{ kind: "filtered" }]);
      await run.undo();
      expect(await schedule(id)).toEqual(before);
    }
  });

  it("a card rated today and not due only gets a history row, so studying a set again and again moves nothing", async () => {
    const { engine, deck, add, schedule, store } = await setup();
    const id = await add("huske");
    await (await engine.startRun(deck.id)).rate("easy");
    const before = await schedule(id);
    for (let i = 0; i < 3; i++) {
      const run = await engine.studyThese(deck.id, "", {});
      expect(run.intervals()!.easy).toBe(daysAhead(before.due!, at(18, 10)) * DAY);
      await run.rate("easy");
      expect(run.current()).toBeNull();
      expect(await schedule(id)).toEqual(before);
    }
    // Anki's kind for an answer that does not count for the schedule.
    expect((await store.all("SELECT kind FROM review ORDER BY id")).slice(1)).toEqual([{ kind: "cram" }, { kind: "cram" }, { kind: "cram" }]);
    const run = await engine.studyThese(deck.id, "", {});
    await run.rate("good");
    await run.undo();
    expect(run.current()?.front).toBe("huske");
    expect((await store.all("SELECT * FROM review")).length).toBe(4);
  });

  it("Again is a lapse, due or not", async () => {
    const { engine, deck, review, schedule } = await setup();
    const id = await review("huske", 100);
    const run = await engine.studyThese(deck.id, "", {});
    await run.rate("again");
    expect(await schedule(id)).toMatchObject({ state: "relearning", lapses: 1 });
    expect(run.current()?.front).toBe("huske");
  });

  it("leaves a learning card that waits for a later day where it is", async () => {
    const { engine, deck, review, schedule, store } = await setup();
    const id = await review("huske", 3, 1);
    await store.run("UPDATE card SET state = 'learning' WHERE id = ?", [id]);
    const { due } = await schedule(id);
    const run = await engine.studyThese(deck.id, "", {});
    await run.rate("hard");
    expect((await schedule(id)).due).toBe(due);
    expect(run.current()).toBeNull();
  });

  it("keeps a card that changed under the run", async () => {
    const { engine, deck, review, store } = await setup();
    const id = await review("huske", 30);
    const run = await engine.studyThese(deck.id, "", {});
    await store.run("UPDATE card SET reps = 9 WHERE id = ?", [id]);
    await run.rate("good");
    expect(run.current()?.front).toBe("huske");
  });
});

describe("stars and tags in Anki files", () => {
  it("an export carries them, and Update it keeps banki's star and newer tags", async () => {
    const { engine, deck, add, flags, clock } = await setup();
    const id = await add("huske", ["norsk::verb"]);
    await add("kanskje");
    await engine.setStarred([id], true);
    const file = await engine.exportApkg(deck.id);

    const other = await setup();
    await other.engine.deleteDeck(other.deck.id);
    await other.engine.importApkg(file);
    const [top] = await other.engine.listDecks();
    const cards = await other.engine.listCards(top.id);
    expect(cards.map((c) => [c.front, c.starred, c.tags])).toEqual([["huske", true, ["norsk::verb"]], ["kanskje", false, []]]);
    expect(await other.flags(cards[0].id)).toBe(2);

    // In banki after the file: the star goes, another comes, and the tags change.
    clock.set(at(19, 10));
    await engine.setStarred([id], false);
    const [, second] = await engine.listCards(deck.id);
    await engine.setStarred([second.id], true);
    await engine.editCard(id, { tags: ["min"] });
    await engine.importApkg(file, { ifHere: "update" });
    expect([await flags(id), await flags(second.id)]).toEqual([0, 2]);
    expect((await engine.getCard(id))!.tags).toEqual(["min"]);
  });
});
