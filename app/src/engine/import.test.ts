import { readFileSync } from "node:fs";
import { DefaultScheduler, Rating, State } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { memoryStore, openFile, testBackup, testExporter } from "../test/memory-store";
import { canEdit, canShow } from "./card-kind";
import { createEngine, flatDecks } from "./engine";
import type { Card, Clock, Engine } from "./engine";
import { makeImporter } from "./import/import-apkg";
import { planImport } from "./import/plan";
import type { ReadCollection } from "./apkg/types";
import { OutOfRoom, type Store } from "./store";

const fixtures = new URL("../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const manifest: Record<string, { cards: { front: string; ord: number; dueInDays?: number; newPosition?: number; s?: number; d?: number }[] }> =
  JSON.parse(readFileSync(new URL("manifest.json", fixtures), "utf8"));

const DAY = 86_400_000;
/** The moment the fixtures were exported, so "due in N days" is the manifest's number. */
const EXPORTED = Date.parse("2026-12-01T10:00:00Z");
const clock: Clock = { now: () => EXPORTED };

const setup = async (wrap: (store: Store) => Store = (s) => s, at: Clock = clock) => {
  const store = await memoryStore();
  const engine = await createEngine({ store, clock: at, importer: makeImporter({ store: wrap(store), clock: at, openFile }), backup: testBackup(store), exporter: testExporter(store) });
  return { store, engine };
};

/** Every card of every deck, with its front, as the app lists them. */
const allCards = async (engine: Awaited<ReturnType<typeof setup>>["engine"]) =>
  (await Promise.all(flatDecks(await engine.listDecks()).map((d) => engine.listCards(d.id)))).flat();
const byFront = (cards: Card[]) => new Map(cards.map((c) => [c.front, c]));
/** What the schedule holds for each card, by front and card number. The engine's cards do not show it yet. */
const schedule = async (store: Store) =>
  new Map(
    (
      await store.all<{ front: string; ord: number; stability: number | null; difficulty: number | null; suspended: number; position: number | null }>(
        `SELECT json_extract(note.fields, '$[0]') AS front, card.ord, card.stability, card.difficulty, card.suspended, card.position
         FROM card JOIN note ON note.id = card.note_id`,
      )
    ).map((r) => [r.front, r]),
  );
/** A card without the ids that differ between two imports. */
const shape = ({ id, deckId, createdAt, ...rest }: Card) => rest;

describe("import: old-format and new-format .apkg", () => {
  it.each(["basic-legacy.apkg", "basic-new.apkg"])("%s: a card due in N days in Anki is due in N days", async (file) => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf(file));
    expect(result.decks).toHaveLength(1);
    expect(result.decks[0]).toMatchObject({ name: "Norsk ord", cards: 5, withHistory: 3, media: 0, missingImages: 0, missingSounds: 0, cannotShow: 0 });
    expect(result.hasScheduling).toBe(true);

    const cards = byFront(await allCards(engine));
    for (const want of manifest[file].cards) {
      const card = cards.get(want.front)!;
      if (want.dueInDays === undefined) {
        expect(card, want.front).toMatchObject({ state: "new", due: null });
      } else {
        expect(card.state, want.front).toBe("review");
        expect(Math.round((card.due! - EXPORTED) / DAY) + 0, want.front).toBe(want.dueInDays);
      }
    }
  });

  it("new cards keep their order", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("basic-legacy.apkg"));
    const sched = await schedule(store);
    const fresh = (await allCards(engine)).filter((c) => c.state === "new").sort((a, b) => sched.get(a.front)!.position! - sched.get(b.front)!.position!);
    expect(fresh.map((c) => [c.front, sched.get(c.front)!.position])).toEqual([["å glede seg til", 4], ["vanskelig", 5]]);
  });

  it("the new and the old export of one deck give the same cards", async () => {
    const [a, b] = await Promise.all([setup(), setup()]);
    await a.engine.importApkg(bytesOf("basic-new.apkg"));
    await b.engine.importApkg(bytesOf("basic-legacy.apkg"));
    const sorted = async (e: typeof a.engine) => (await allCards(e)).map(shape).sort((x, y) => x.front.localeCompare(y.front));
    expect(await sorted(a.engine)).toEqual(await sorted(b.engine));
  });

  it("keeps the memory of an FSRS deck, so the next intervals match ts-fsrs", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("fsrs-legacy.apkg"));
    const cards = byFront(await allCards(engine));
    const sched = await schedule(store);
    const scheduler = await DefaultScheduler({ version: "FSRS-6" });
    const nextDays = (memory: { stability: number; difficulty: number }, due: number) => {
      const card = scheduler.newCard({ now: new Date(due - memory.stability * DAY) });
      const studied = { ...card, ...memory, state: State.Review, dueAt: new Date(due), lastReviewAt: new Date(due - memory.stability * DAY) };
      return [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy].map((grade) => scheduler.review({ card: studied, grade, now: new Date(due) }).card.dueAt.getTime() - due);
    };
    for (const want of manifest["fsrs-legacy.apkg"].cards.filter((c) => c.s !== undefined)) {
      const card = cards.get(want.front)!;
      const memory = { stability: sched.get(want.front)!.stability!, difficulty: sched.get(want.front)!.difficulty! };
      expect(memory.stability, want.front).toBeCloseTo(want.s!, 3);
      expect(memory.difficulty, want.front).toBeCloseTo(want.d!, 2);
      expect(nextDays(memory, card.due!), want.front).toEqual(nextDays({ stability: want.s!, difficulty: want.d! }, card.due!));
      expect(Math.round((card.due! - EXPORTED) / DAY) + 0, want.front).toBe(want.dueInDays);
    }
  });

  it("builds the memory of an SM-2 deck from its review log and keeps Anki's due date", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("sm2-new.apkg"));
    const cards = byFront(await allCards(engine));
    const sched = await schedule(store);
    for (const want of manifest["sm2-new.apkg"].cards) {
      const card = cards.get(want.front)!;
      const memory = sched.get(want.front)!;
      if (want.dueInDays === undefined) {
        expect(memory.stability, want.front).toBeNull();
        continue;
      }
      expect(memory.stability, want.front).toBeGreaterThan(0);
      expect(memory.difficulty, want.front).toBeGreaterThanOrEqual(1);
      expect(memory.difficulty, want.front).toBeLessThanOrEqual(10);
      expect(Math.round((card.due! - EXPORTED) / DAY) + 0, want.front).toBe(want.dueInDays);
    }
    // huske: Hard, Again, Easy. The Again lowered its memory and the Easy lifted it.
    expect(sched.get("huske")!.stability).toBeGreaterThan(sched.get("kanskje")!.stability!);
  });

  it("a file exported without scheduling brings all cards in as new and says so", async () => {
    const { engine, store } = await setup();
    const result = await engine.importApkg(bytesOf("basic-no-scheduling.apkg"));
    expect(result.hasScheduling).toBe(false);
    expect(result.decks[0]).toMatchObject({ cards: 5, withHistory: 0 });
    expect((await allCards(engine)).every((c) => c.state === "new")).toBe(true);
    expect([...(await schedule(store)).values()].every((c) => c.stability === null)).toBe(true);
  });

  it("keeps a suspended card suspended", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("suspended.apkg"));
    const sched = await schedule(store);
    expect(sched.get("huske")!.suspended).toBe(1);
    expect(sched.get("kanskje")!.suspended).toBe(0);
  });

  it("makes two linked cards from a two-way note", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    const cards = await allCards(engine);
    expect(cards).toHaveLength(6);
    const linked = cards.filter((c) => c.linked);
    expect(linked).toHaveLength(4);
    const [one, two] = linked.slice(0, 2);
    expect(one.front).toBe(two.back);
    expect(one.back).toBe(two.front);
    expect(linked.every((c) => c.kind === "reversed" && canEdit(c))).toBe(true);
  });

  it("counts cards banki cannot show, and keeps them", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("image-occlusion.apkg"));
    expect(result.decks[0]).toMatchObject({ cards: 2, cannotShow: 2 });
    expect((await allCards(engine)).every((c) => c.kind === "other" && !canShow(c))).toBe(true);
  });

  it("counts the media a deck holds and the media it misses", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("media.apkg"));
    expect(result.decks[0]).toMatchObject({ cards: 3, media: 2, missingImages: 1, missingSounds: 0 });
  });

  it("brings in every deck of a file, named in full, the parent too, and no empty Default deck", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("subdecks.apkg"));
    expect(result.decks.map((d) => [d.name, d.cards]).sort()).toEqual([["Norsk", 0], ["Norsk::Substantiv", 3], ["Norsk::Verb", 3]]);
    expect(flatDecks(await engine.listDecks()).map((d) => d.path).sort()).toEqual(["Norsk", "Norsk::Substantiv", "Norsk::Verb"]);
  });

  it("makes a tree of the decks of a file: one parent, two sub-decks with their own part of the name, counts that add up", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const [norsk, ...others] = await engine.listDecks();
    expect(others).toEqual([]);
    expect(norsk).toMatchObject({ name: "Norsk", parentId: null, cards: 6, new: 6, newAvailable: 6 });
    expect(norsk.children.map((d) => [d.parentId, d.cards, d.children.length])).toEqual([[norsk.id, 3, 0], [norsk.id, 3, 0]]);
    expect(norsk.children.map((d) => d.name).sort()).toEqual(["Substantiv", "Verb"]);
  });

  it("reads a run on the parent as all six cards, and a run on one sub-deck as its three", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const [norsk] = await engine.listDecks();
    expect((await engine.startRun(norsk.id)).cardsLeft()).toBe(6);
    expect((await engine.startRun(norsk.children[0].id)).cardsLeft()).toBe(3);
  });

  it("deletes the whole tree with the parent, and Undo brings it back", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const [norsk] = await engine.listDecks();
    await engine.deleteDeck(norsk.id);
    expect(await engine.listDecks()).toEqual([]);
    await engine.undeleteDeck(norsk.id);
    expect((await engine.listDecks())[0]).toMatchObject({ cards: 6, children: [{ cards: 3 }, { cards: 3 }] });
  });

  it("finds the decks it wrote by its own keys when other decks are written before and after its write", async () => {
    let other: Engine | null = null;
    const { engine } = await setup((s) => ({
      ...s,
      async batch(statements) {
        await other!.createDeck("Before");
        await s.batch(statements);
        await other!.createDeck("After");
      },
    }));
    other = engine;
    const result = await engine.importApkg(bytesOf("subdecks.apkg"));
    const tree = await engine.listDecks();
    const norsk = tree.find((d) => d.name === "Norsk")!;
    expect(result.decks.map((d) => d.id).sort()).toEqual([norsk.id, ...norsk.children.map((c) => c.id)].sort());
    expect(result.decks.map((d) => d.name).sort()).toEqual(["Norsk", "Norsk::Substantiv", "Norsk::Verb"]);
    expect(norsk.children.map((c) => c.cards)).toEqual([3, 3]);
    expect(tree.map((d) => d.name).sort()).toEqual(["After", "Before", "Norsk"]);
  });

  it("gives each new deck a cover from the built-in set", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("subdecks.apkg"));
    expect(new Set(result.decks.map((d) => d.cover)).size).toBe(3);
    expect(flatDecks(await engine.listDecks()).map((d) => d.cover).sort()).toEqual(result.decks.map((d) => d.cover).sort());
  });

  it("keeps the real due date of a card that was in a filtered deck", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("collection.colpkg"));
    const card = byFront(await allCards(engine)).get("kanskje")!;
    expect(Math.round((card.due! - EXPORTED) / DAY)).toBe(-7);
  });

  it("shows each cloze card with its own blank on the front and its answer on the back, read-only", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("cloze.apkg"));
    expect(result.decks[0]).toMatchObject({ cards: 3, cannotShow: 0 });
    const cards = await allCards(engine);
    expect(cards.every((c) => c.kind === "cloze" && canShow(c) && !canEdit(c))).toBe(true);
    // Note 1 makes card 1 and card 2: the other cloze stays as text.
    const [one, two, three] = ["gleder", "til", "Kanskje"].map((word) => cards.find((c) => c.back.includes(`<span class="cloze">${word}</span>`))!);
    expect(one.front).toBe('Jeg <span class="cloze cloze-blank" role="img" aria-label="blank">•••</span> meg til ferien.');
    expect(one.back).toBe('Jeg <span class="cloze">gleder</span> meg til ferien.<div class="cloze-extra">to look forward to</div>');
    expect(two.front).toBe('Jeg gleder meg <span class="cloze cloze-blank" role="img" aria-label="blank">•••</span> ferien.');
    expect(two.back).toBe('Jeg gleder meg <span class="cloze">til</span> ferien.<div class="cloze-extra">to look forward to</div>');
    expect(three.front).toBe('<span class="cloze cloze-blank" role="img" aria-label="blank">•••</span> kommer han i morgen.');
    expect([one.linked, two.linked, three.linked]).toEqual([true, true, false]);
  });

  it("rates a cloze card and keeps its Anki schedule", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("cloze.apkg"));
    const [deck] = await engine.listDecks();
    const run = await engine.startRun(deck.id);
    expect(run.current()?.kind).toBe("cloze");
    expect(run.intervals()).not.toBeNull();
    await run.rate("good");
    expect(run.summary().answers).toBe(1);
  });

  it("shows a type-in-the-answer card as a basic card", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("reversed-and-typein.apkg"));
    expect(result.decks[0]).toMatchObject({ cards: 6, cannotShow: 0 });
    const typein = (await allCards(engine)).filter((c) => /type it/.test(c.front));
    expect(typein).toHaveLength(2);
    expect(typein.every((c) => c.kind === "basic" && canEdit(c) && !c.linked)).toBe(true);
  });

  it("keeps image occlusion cards as plain text it cannot show", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("image-occlusion.apkg"));
    const cards = await allCards(engine);
    expect(cards.map((c) => c.kind)).toEqual(["other", "other"]);
    // The shapes and the image are not text. The header is.
    expect(cards.map((c) => c.front)).toEqual(["Norge", "Norge"]);
    const [deck] = await engine.listDecks();
    expect(deck).toMatchObject({ cards: 2, cannotShow: 2, new: 0 });
    expect((await engine.startRun(deck.id)).current()).toBeNull();
  });

  it("finds the new decks again when the clock moves during the import", async () => {
    const store = await memoryStore();
    let t = EXPORTED;
    const moving: Clock = { now: () => (t += 7) };
    const engine = await createEngine({ store, clock: moving, importer: makeImporter({ store, clock: moving, openFile }), backup: testBackup(store), exporter: testExporter(store) });
    const result = await engine.importApkg(bytesOf("subdecks.apkg"));
    expect(result.decks.map((d) => d.id).sort()).toEqual(flatDecks(await engine.listDecks()).map((d) => d.id).sort());
  });

  it("reports progress", async () => {
    const { engine } = await setup();
    const seen: string[] = [];
    await engine.importApkg(bytesOf("basic-legacy.apkg"), { onProgress: (p) => void seen.push(`${p.step} ${p.done}/${p.total}`) });
    expect(seen).toContain("cards 5/5");
    expect(seen.at(-1)).toMatch(/^writing 0\//);
  });

  it("rejects a file that is not an Anki deck, and saves nothing", async () => {
    const { engine } = await setup();
    await expect(engine.importApkg(bytesOf("not-a-deck.txt"))).rejects.toMatchObject({ name: "NotAnAnkiDeck" });
    expect(await engine.listDecks()).toEqual([]);
  });

  it("rejects a cut-off file, and saves nothing", async () => {
    const { engine } = await setup();
    await expect(engine.importApkg(bytesOf("cut-off.apkg"))).rejects.toMatchObject({ name: "BrokenFile" });
    expect(await engine.listDecks()).toEqual([]);
  });
});

describe("import: rare files", () => {
  const FRONTS = ["huske", "kanskje", "selvfølgelig", "å glede seg til", "vanskelig"];

  it("a file with no scheduling says so, and every card is new and playable", async () => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf("basic-no-scheduling.apkg"));
    expect(result).toMatchObject({ hasScheduling: false });
    const run = await engine.startRun(result.decks[0].id);
    expect(run.cardsLeft()).toBe(5);
  });

  it("marks a suspended card paused and keeps it out of review, even when it is due", async () => {
    const { engine } = await setup();
    const { decks } = await engine.importApkg(bytesOf("suspended.apkg"));
    const cards = byFront(await engine.listCards(decks[0].id));
    expect(cards.get("huske")).toMatchObject({ paused: true, state: "review" });
    expect(cards.get("kanskje")!.paused).toBe(false);

    // A month on, huske is due. It is still not offered.
    const later: Clock = { now: () => EXPORTED + 30 * DAY };
    const { engine: lateEngine } = await setup((s) => s, later);
    const imported = await lateEngine.importApkg(bytesOf("suspended.apkg"));
    const run = await lateEngine.startRun(imported.decks[0].id);
    const seen: string[] = [];
    for (let card = run.current(); card; card = run.current()) {
      seen.push(card.front);
      await run.rate("good");
    }
    expect(seen).not.toContain("huske");
    expect(seen.length).toBeGreaterThan(0);
    expect((await lateEngine.listDecks())[0].due).toBe(0);
  });

  it.each(["collection.colpkg", "collection-legacy.colpkg"])("%s imports as everything, with its filtered card in its home deck and its paused card", async (name) => {
    const { engine } = await setup();
    const result = await engine.importApkg(bytesOf(name));
    expect(result.hasScheduling).toBe(true);
    expect(result.decks.map((d) => d.name).sort()).toEqual(["Norsk ord"]);
    const cards = byFront(await allCards(engine));
    expect([...cards.keys()].sort()).toEqual([...FRONTS].sort());
    expect(cards.get("huske")).toMatchObject({ paused: true });
    // The filtered-deck card comes in with its real due date.
    expect(Math.round((cards.get("kanskje")!.due! - EXPORTED) / DAY)).toBe(-7);
  });

  it("says banki ran out of room when the disk fills during the write, and saves nothing", async () => {
    const { engine, store } = await setup();
    // A real SQLITE_FULL: the database may grow by one page only.
    const [{ pages }] = await store.all<{ pages: number }>("SELECT page_count AS pages FROM pragma_page_count");
    await store.run(`PRAGMA max_page_count = ${pages + 1}`);
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"))).rejects.toMatchObject({ name: "OutOfRoom", message: "banki ran out of room." });
    expect(await engine.listDecks()).toEqual([]);
  });

  it("stops before the write when the package cannot fit", async () => {
    const store = await memoryStore();
    const checkRoom = async () => { throw new OutOfRoom(); };
    const engine = await createEngine({ store, clock, importer: makeImporter({ store, clock, openFile, checkRoom }), backup: testBackup(store), exporter: testExporter(store) });
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"))).rejects.toMatchObject({ name: "OutOfRoom" });
    expect(await engine.listDecks()).toEqual([]);
  });
});

describe("import: all or nothing", () => {
  it("a cancel before the write leaves nothing", async () => {
    const { engine } = await setup();
    const controller = new AbortController();
    controller.abort();
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(await engine.listDecks()).toEqual([]);
  });

  it("a cancel while reading leaves nothing", async () => {
    const { engine } = await setup();
    const controller = new AbortController();
    await expect(
      engine.importApkg(bytesOf("basic-legacy.apkg"), { signal: controller.signal, onProgress: () => controller.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await engine.listDecks()).toEqual([]);
  });

  it("a write that fails halfway leaves nothing", async () => {
    // The last statement fails, after every row was written.
    const failing = (store: Store): Store => ({
      ...store,
      batch: (statements) => store.batch([...statements, { sql: "INSERT INTO no_such_table VALUES (1)" }]),
    });
    const { engine } = await setup(failing);
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"))).rejects.toThrow();
    expect(await engine.listDecks()).toEqual([]);
  });

  it("cannot be cancelled once the write is reported", async () => {
    const { engine } = await setup();
    const controller = new AbortController();
    const result = await engine.importApkg(bytesOf("basic-legacy.apkg"), {
      signal: controller.signal,
      onProgress: (p) => { if (p.step === "writing") controller.abort(); },
    });
    expect(result.decks[0].cards).toBe(5);
    expect((await engine.listDecks())[0].cards).toBe(5);
  });

  it("another write while the import runs does not clash with it", async () => {
    let engine!: Engine;
    // A deck and a card are made between the end of planning and the write.
    const racing = (store: Store): Store => ({
      ...store,
      batch: async (statements) => {
        const deck = await engine.createDeck("Midway");
        await engine.addCard(deck.id, { front: "a", back: "b" });
        return store.batch(statements);
      },
    });
    const made = await setup(racing);
    engine = made.engine;
    const result = await engine.importApkg(bytesOf("basic-legacy.apkg"));
    const decks = await engine.listDecks();
    expect(decks.map((d) => [d.name, d.cards]).sort()).toEqual([["Midway", 1], ["Norsk ord", 5]]);
    expect(result.decks[0].id).toBe(decks.find((d) => d.name === "Norsk ord")!.id);
  });

  it("a deck that is already here is refused and the first import stays whole", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("basic-legacy.apkg"));
    await expect(engine.importApkg(bytesOf("basic-legacy.apkg"))).rejects.toMatchObject({ name: "AlreadyHere", message: "Norsk ord is already here." });
    const decks = await engine.listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].cards).toBe(5);
  });
});

describe("import: the same deck again", () => {
  const front = async (store: Store, text: string) =>
    (await store.all<{ fields: string; state: string; due: number | null; last_review: number | null }>(
      "SELECT note.fields, card.state, card.due, card.last_review FROM card JOIN note ON note.id = card.note_id WHERE json_extract(note.fields, '$[0]') = ?",
      [text],
    ))[0];

  it("Update it takes the newer text, keeps the newer progress, adds what is new and deletes nothing", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const v1 = await front(store, "huske");
    const result = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });

    const decks = await engine.listDecks();
    expect(decks.map((d) => [d.name, d.cards])).toEqual([["Norsk ord", 5]]);
    expect(result.decks.map((d) => [d.id, d.name, d.cards])).toEqual([[decks[0].id, "Norsk ord", 5]]);
    // huske: the file holds older progress, so banki's stays.
    expect(await front(store, "huske")).toEqual(v1);
    // kanskje: newer text, and newer progress than v1.
    expect(byFront(await allCards(engine)).get("kanskje")!.back).toBe("perhaps");
    // selvfølgelig was new, and was reviewed in the file: the progress comes in.
    expect(await front(store, "selvfølgelig")).toMatchObject({ state: "review" });
    expect(Math.round(((await front(store, "selvfølgelig")).due! - EXPORTED) / DAY)).toBe(-1);
  });

  it("counts the cards updated, added and kept", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const { update } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 2, added: 0, kept: 3, skipped: 0 });
  });

  it("Update it twice changes nothing the second time", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    const dump = () => store.all("SELECT * FROM card ORDER BY id");
    const before = await dump();
    const { update } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 0, kept: 5, skipped: 0 });
    expect(await dump()).toEqual(before);
  });

  it("keeps a card's progress when banki's rating is newer than the file", async () => {
    let now = EXPORTED;
    const { engine, store } = await setup((s) => s, { now: () => now });
    const { decks } = await engine.importApkg(bytesOf("reimport-v1.apkg"));
    now = EXPORTED + DAY;
    const run = await engine.startRun(decks[0].id);
    while (run.current() && run.current()!.front !== "selvfølgelig") await run.rate("good");
    await run.rate("good");
    const mine = await front(store, "selvfølgelig");
    expect(mine.state).not.toBe("new");
    const { update } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(await front(store, "selvfølgelig")).toEqual(mine);
    expect(update!.kept).toBeGreaterThanOrEqual(1);
  });

  it("takes the learning step and the file's newer reviews with the progress", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("fsrs-legacy.apkg"));
    const card = await store.all<{ id: number }>("SELECT card.id FROM card JOIN note ON note.id = card.note_id WHERE json_extract(note.fields, '$[0]') = 'huske'");
    const log = () => store.all<{ reviewed_at: number }>("SELECT reviewed_at FROM review WHERE card_id = ? ORDER BY reviewed_at", [card[0].id]);
    const all = await log();
    expect(all.length).toBeGreaterThan(1);
    // Banki is behind: its card is older, with the last review row and a learning step missing.
    await store.run("DELETE FROM review WHERE card_id = ? AND reviewed_at = ?", [card[0].id, all.at(-1)!.reviewed_at]);
    await store.run("UPDATE card SET modified_at = 0, last_review = 0, step = 5 WHERE id = ?", [card[0].id]);
    await engine.importApkg(bytesOf("fsrs-legacy.apkg"), { ifHere: "update" });
    expect(await log()).toEqual(all);
    expect((await store.all<{ step: number }>("SELECT step FROM card WHERE id = ?", [card[0].id]))[0].step).toBe(0);
  });

  it("adds a card that the deck did not have to the deck that is here, and a deck that is not here", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v2.apkg"));
    // Take a card away: the file has it, banki does not.
    const [deck] = await engine.listDecks();
    const card = (await engine.listCards(deck.id)).find((c) => c.front === "vanskelig")!;
    await engine.deleteCard(card.id);
    const { update } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 1, kept: 4, skipped: 0 });
    expect((await engine.listDecks()).map((d) => [d.name, d.cards])).toEqual([["Norsk ord", 5]]);
    expect(await store.all("SELECT 1 FROM note WHERE guid IS NULL")).toEqual([]);
  });

  it("Update it makes a deck that is not here", async () => {
    const { engine } = await setup();
    const { update, decks } = await engine.importApkg(bytesOf("reimport-v1.apkg"), { ifHere: "update" });
    expect(update).toEqual({ updated: 0, added: 5, kept: 0, skipped: 0 });
    expect(decks).toHaveLength(1);
    expect(await engine.listDecks()).toHaveLength(1);
  });

  it("Keep both imports the file as a new deck", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const result = await engine.importApkg(bytesOf("reimport-v1.apkg"), { ifHere: "keepBoth" });
    const decks = await engine.listDecks();
    expect(decks.map((d) => [d.name, d.cards])).toEqual([["Norsk ord", 5], ["Norsk ord (2)", 5]]);
    expect(result.decks[0].id).toBe(decks[1].id);
    expect(result.update).toBeUndefined();
    // The first copy still holds its own cards.
    expect(await engine.listCards(decks[0].id)).toHaveLength(5);
    expect(await engine.listCards(decks[1].id)).toHaveLength(5);
  });

  it("A new import whose deck has the name of another deck is named (2)", async () => {
    const { engine } = await setup();
    await engine.createDeck("Norsk ord");
    const result = await engine.importApkg(bytesOf("reimport-v1.apkg"));
    expect((await engine.listDecks()).map((d) => d.name)).toEqual(["Norsk ord", "Norsk ord (2)"]);
    expect(result.decks[0].name).toBe("Norsk ord (2)");
  });

  it("Keep both gives every note a guid of its own and names the next copy (3)", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    await engine.importApkg(bytesOf("reimport-v1.apkg"), { ifHere: "keepBoth" });
    await engine.importApkg(bytesOf("reimport-v1.apkg"), { ifHere: "keepBoth" });
    expect((await engine.listDecks()).map((d) => d.name)).toEqual(["Norsk ord", "Norsk ord (2)", "Norsk ord (3)"]);
    const [{ notes, guids }] = await store.all<{ notes: number; guids: number }>("SELECT COUNT(*) AS notes, COUNT(DISTINCT guid) AS guids FROM note");
    expect(notes).toBe(15);
    expect(guids).toBe(15);
  });

  it("Update it finds a deck the user renamed and leaves a moved card where it is", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const [deck] = await engine.listDecks();
    await engine.renameDeck(deck.id, "Mine");
    const other = await engine.createDeck("Other");
    const moved = (await engine.listCards(deck.id)).find((c) => c.front === "vanskelig")!;
    await store.run("UPDATE card SET deck_id = ? WHERE id = ?", [other.id, moved.id]);
    const { decks, update } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect((await engine.listDecks()).map((d) => [d.name, d.cards])).toEqual([["Mine", 4], ["Other", 1]]);
    expect(decks[0]).toMatchObject({ id: deck.id, name: "Mine" });
    expect(update!.added).toBe(0);
  });

  it("marks the media for cleanup when an update changes note text", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    await store.run("DELETE FROM pending_cleanup");
    await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(await store.all("SELECT 1 FROM pending_cleanup")).toHaveLength(1);
  });

  it("reports the cover and emoji of a deck that is here", async () => {
    const { engine } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const [deck] = await engine.listDecks();
    await engine.setCover(deck.id, { cover: "peach", emoji: "🎸" });
    const { decks } = await engine.importApkg(bytesOf("reimport-v2.apkg"), { ifHere: "update" });
    expect(decks[0]).toMatchObject({ cover: "peach", emoji: "🎸" });
  });

  it("updates the decks of a file with sub-decks, and makes only the ones that are missing", async () => {
    const { engine } = await setup();
    const first = await engine.importApkg(bytesOf("subdecks.apkg"));
    const paths = async () => flatDecks(await engine.listDecks()).map((d) => d.path);
    const names = await paths();
    expect(names.length).toBeGreaterThan(1);
    const second = await engine.importApkg(bytesOf("subdecks.apkg"), { ifHere: "update" });
    expect(await paths()).toEqual(names);
    expect(second.update).toMatchObject({ added: 0, skipped: 0 });
    expect(second.decks.map((d) => d.id)).toEqual(first.decks.map((d) => d.id));
    const copy = await engine.importApkg(bytesOf("subdecks.apkg"), { ifHere: "keepBoth" });
    expect(copy.decks.every((d) => d.name.split("::")[0].endsWith(" (2)"))).toBe(true);
    // Only the top deck is renamed: the whole tree goes under "Norsk (2)".
    const tops = await engine.listDecks();
    expect(tops.map((d) => d.name)).toEqual(["Norsk", "Norsk (2)"]);
    expect(tops[1].children.map((d) => d.name).sort()).toEqual(["Substantiv", "Verb"]);
  });

  it("updates the user's sub-deck, even renamed, and puts a missing one under the deck that is here", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("subdecks.apkg"));
    const [norsk] = await engine.listDecks();
    const verb = norsk.children.find((d) => d.name === "Verb")!;
    await engine.renameDeck(verb.id, "Verbs");
    await store.run("DELETE FROM deck WHERE id = (SELECT id FROM deck WHERE name = 'Substantiv')");
    const again = await engine.importApkg(bytesOf("subdecks.apkg"), { ifHere: "update" });
    const [top] = await engine.listDecks();
    expect(top.children.map((d) => d.name).sort()).toEqual(["Substantiv", "Verbs"]);
    expect(top.children.find((d) => d.name === "Verbs")!.id).toBe(verb.id);
    expect(again.decks.map((d) => d.name).sort()).toEqual(["Norsk", "Norsk::Substantiv", "Norsk::Verbs"]);
    expect(top.cards).toBe(6);
  });

  it("a write that fails leaves the first import whole", async () => {
    const wrapped = (store: Store): Store => ({ ...store, batch: async (statements) => store.batch([...statements, { sql: "INSERT INTO nothing VALUES (1)" }]) });
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("reimport-v1.apkg"));
    const dump = () => store.all("SELECT * FROM note JOIN card ON card.note_id = note.id ORDER BY card.id");
    const before = await dump();
    const failing = makeImporter({ store: wrapped(store), clock, openFile });
    await expect(failing(bytesOf("reimport-v2.apkg"), { ifHere: "update" })).rejects.toThrow();
    expect(await dump()).toEqual(before);
  });
});

describe("import: Undo of a deleted card", () => {
  it("brings back an imported card with its schedule, memory and review log", async () => {
    const { engine, store } = await setup();
    await engine.importApkg(bytesOf("fsrs-legacy.apkg"));
    const card = byFront(await allCards(engine)).get("huske")!;
    const dump = async () => ({
      // `shows` is worked out again after an Undo (`shows.test.ts`).
      card: (await store.all("SELECT * FROM card WHERE id = ?", [card.id])).map(({ shows: _, ...row }) => row),
      note: await store.all("SELECT * FROM note WHERE id = (SELECT note_id FROM card WHERE id = ?)", [card.id]),
      reviews: await store.all("SELECT * FROM review WHERE card_id = ? ORDER BY id", [card.id]),
    });
    const before = await dump();
    expect(before.reviews.length).toBeGreaterThan(0);

    const deleted = await engine.deleteCard(card.id);
    expect((await dump()).card).toEqual([]);
    await deleted.undo();
    expect(await dump()).toEqual(before);
  });
});

describe("import: planning", () => {
  const col = (over: Partial<ReadCollection>): ReadCollection => ({
    decks: [{ id: 1, name: "A", children: [], isEmptyDefault: false }],
    noteTypes: [{ id: 7, name: "Basic", kind: "normal", fields: ["Front", "Back"], templates: [{ name: "Card 1", front: "{{Front}}", back: "{{Back}}" }], css: "", source: { config: new Uint8Array(), originalStockKind: 1 } }],
    notes: [{ id: 3, guid: "g", noteTypeId: 7, fields: ['<img src="e\u0301.png">', "back"], tags: [], modifiedAt: 0 }],
    cards: [{ id: 5, noteId: 3, template: 0, deckId: 1, suspended: false, interval: 0, ease: 0, reps: 0, lapses: 0, flag: 0, modifiedAt: 0, lastReviewedAt: null, sourceData: "", memory: null, state: "new", position: 1 }],
    reviews: [],
    media: new Map(),
    missingMedia: [],
    hasScheduling: false,
    ...over,
  });
  const plan = (c: ReadCollection) => planImport(c, { now: 0, importKey: "k", existingDecks: 0, replay: () => null, tick: async () => {} });

  it("finds a media file whose name is written in another Unicode form in the card text", async () => {
    const { decks } = await plan(col({ media: new Map([["\u00e9.png", new Uint8Array([1])]]) }));
    expect(decks[0]).toMatchObject({ media: 1, missingImages: 0, missingSounds: 0 });
  });

  it("counts a missing sound apart from a missing image", async () => {
    const { decks } = await plan(col({ notes: [{ id: 3, guid: "g", noteTypeId: 7, fields: ['<img src="a.png">[sound:a.mp3]', "[sound:b.mp3]"], tags: [], modifiedAt: 0 }] }));
    expect(decks[0]).toMatchObject({ media: 0, missingImages: 1, missingSounds: 2 });
  });

  it("does not write a media file with an unsafe name", async () => {
    const { statements } = await plan(col({ media: new Map([["../evil.png", new Uint8Array([1])]]) }));
    expect(statements.some((s) => s.sql.includes("INTO media"))).toBe(false);
  });

  it("makes a real deck of a parent that only shows in a sub-deck's name", async () => {
    const { decks } = await plan(col({ decks: [{ id: null, name: "Norsk", isEmptyDefault: false, children: [{ id: 1, name: "Verb", children: [], isEmptyDefault: false }] }] }));
    expect(decks.map((d) => [d.name, d.cards])).toEqual([["Norsk", 0], ["Norsk::Verb", 1]]);
  });

  it("links a sub-deck to its parent by place in the list, and a deck with no parent to none", async () => {
    const { statements } = await plan(col({ decks: [{ id: null, name: "Norsk", isEmptyDefault: false, children: [{ id: 1, name: "Verb", children: [], isEmptyDefault: false }] }] }));
    const links = statements.filter((s) => s.sql.startsWith("UPDATE deck SET parent_id"));
    expect(links.map((s) => s.params)).toEqual([["k:0", "k:1"]]);
  });
});

describe("import: planning an update", () => {
  const type = { id: 7, name: "Basic", kind: "normal" as const, fields: ["Front", "Back"], templates: [{ name: "Card 1", front: "{{Front}}", back: "{{Back}}" }], css: "", source: { config: new Uint8Array(), originalStockKind: 1 } };
  const col = (over: Partial<ReadCollection> = {}, fields = ["front", "back"], noteType = type): ReadCollection => ({
    decks: [{ id: 1, name: "A", children: [], isEmptyDefault: false }],
    noteTypes: [noteType],
    notes: [{ id: 3, guid: "g", noteTypeId: noteType.id, fields, tags: [], modifiedAt: 2000 }],
    cards: [{ id: 5, noteId: 3, template: 0, deckId: 1, suspended: false, interval: 0, ease: 0, reps: 0, lapses: 0, flag: 0, modifiedAt: 1000, lastReviewedAt: null, sourceData: "", memory: null, state: "new", position: 1 }],
    reviews: [], media: new Map(), missingMedia: [], hasScheduling: false, ...over,
  });
  const here = (kind = "basic", fields = '["old","back"]') => ({
    decks: [{ id: 1, name: "A", path: "A", parentId: null, emoji: "📚" as const, cover: "sun" as const }],
    notes: new Map([["g", { kind, fields, mod: 1000 }]]),
    cards: new Map([["g#0", { deckId: 1, state: "new", scheduledAt: 5000, modifiedAt: 5000, latestReview: 0 }]]),
  });
  const plan = (c: ReadCollection, more: Partial<Parameters<typeof planImport>[1]> = {}) =>
    planImport(c, { now: 0, importKey: "k", existingDecks: 1, replay: () => null, tick: async () => {}, ...more });

  it("counts a card whose text alone changed as updated", async () => {
    const { update } = await plan(col(), { existing: here() });
    expect(update).toEqual({ updated: 1, added: 0, kept: 0, skipped: 0 });
  });

  it("skips a note, and its cards, whose kind differs from the one here", async () => {
    const { update, statements } = await plan(col(), { existing: here("cloze") });
    expect(update).toEqual({ updated: 0, added: 0, kept: 0, skipped: 1 });
    expect(statements).toEqual([]);
  });

  it("renames a media file whose name is taken by other bytes, in the notes too, and leaves one with the same bytes", async () => {
    const media = new Map([["a.png", new Uint8Array([1])], ["same.png", new Uint8Array([2])], ["_s.css", new Uint8Array([3])]]);
    const file = (n: number) => ({ bytes: new Uint8Array([n]), type: "" });
    const mediaHere = new Map([["a.png", file(9)], ["same.png", file(2)], ["_s.css", file(9)]]);
    const { statements } = await plan(col({ media }, ['<img src="a.png"> [sound:a.png]', "back"]), { mediaHere });
    const written = statements.filter((s) => s.sql.includes("INTO media")).flatMap((s) => s.params!.filter((p) => typeof p === "string"));
    // SHA-1 of the byte 0x01.
    const renamed = "a-bf8b4530d8d246dd74ac53a13471bba17941dff7.png";
    expect(written).toEqual([renamed]);
    const note = statements.find((s) => s.sql.includes("INTO note"))!;
    expect(note.params).toContain(JSON.stringify([`<img src="${renamed}"> [sound:${renamed}]`, "back"]));
  });
});

describe("import: a renamed media file nobody uses", () => {
  it("is not written", async () => {
    const type = { id: 7, name: "Basic", kind: "normal" as const, fields: ["Front", "Back"], templates: [{ name: "Card 1", front: "{{Front}}", back: "{{Back}}" }], css: "", source: { config: new Uint8Array(), originalStockKind: 1 } };
    const col: ReadCollection = {
      decks: [{ id: 1, name: "A", children: [], isEmptyDefault: false }], noteTypes: [type],
      notes: [{ id: 3, guid: "g", noteTypeId: 7, fields: ["front", "back"], tags: [], modifiedAt: 1 }],
      cards: [{ id: 5, noteId: 3, template: 0, deckId: 1, suspended: false, interval: 0, ease: 0, reps: 0, lapses: 0, flag: 0, modifiedAt: 0, lastReviewedAt: null, sourceData: "", memory: null, state: "new", position: 1 }],
      reviews: [], media: new Map([["a.png", new Uint8Array([1])]]), missingMedia: [], hasScheduling: false,
    };
    const { statements } = await planImport(col, { now: 0, importKey: "k", existingDecks: 0, replay: () => null, tick: async () => {}, mediaHere: new Map([["a.png", { bytes: new Uint8Array([9]), type: "" }]]) });
    expect(statements.some((s) => s.sql.includes("INTO media"))).toBe(false);
  });
});

describe("import with review", () => {
  it("an imported deck studies at once: the overdue cards come first and a rating is saved", async () => {
    const { engine, store } = await setup();
    const { decks } = await engine.importApkg(bytesOf("basic-new.apkg"));
    const run = await engine.startRun(decks[0].id);
    // Two cards were overdue and two are new; the one due in 15 days stays out.
    expect(run.cardsLeft()).toBe(4);
    const card = run.current()!;
    expect(card.state).toBe("review");
    await run.rate("good");
    const [row] = await store.all<{ reps: number; last_review: number }>("SELECT reps, last_review FROM card WHERE id = ?", [card.id]);
    expect(row.last_review).toBe(EXPORTED);
    expect(row.reps).toBeGreaterThan(0);
  });

  it("a learning card from the import, with step 0, can be rated", async () => {
    const { engine, store } = await setup();
    const { decks } = await engine.importApkg(bytesOf("fsrs-legacy.apkg"));
    const [card] = (await engine.listCards(decks[0].id)).filter((c) => c.state === "review");
    // Anki's learning cards come in as `learning` with step 0.
    await store.run("UPDATE card SET state = 'learning', due = ?, step = 0 WHERE id = ?", [EXPORTED - 60_000, card.id]);
    const run = await engine.startRun(decks[0].id);
    const first = run.current()!;
    expect(first.id).toBe(card.id);
    await run.rate("good");
    const [after] = await store.all<{ state: string; due: number }>("SELECT state, due FROM card WHERE id = ?", [card.id]);
    expect(after.due).toBeGreaterThan(EXPORTED);
  });
});

describe("plain http: no randomUUID, no subtle", () => {
  it("imports a deck and adds a card without them", async () => {
    const { randomUUID } = crypto;
    const subtle = Object.getOwnPropertyDescriptor(crypto, "subtle");
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    Object.defineProperty(crypto, "subtle", { value: undefined, configurable: true });
    try {
      const { engine } = await setup();
      const res = await engine.importApkg(bytesOf("basic-new.apkg"));
      expect(res.decks.length).toBeGreaterThan(0);
      const deck = (await engine.listDecks())[0]!;
      await engine.addCard(deck.id, { front: "hei", back: "hello" });
    } finally {
      Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true });
      if (subtle) Object.defineProperty(crypto, "subtle", subtle);
    }
  });
});
