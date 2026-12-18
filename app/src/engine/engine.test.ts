import { describe, expect, it } from "vitest";
import { memoryStore, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";
import type { Clock } from "./engine";

const fixedClock = (start = Date.UTC(2026, 11, 18, 9, 0, 0)): Clock & { set(ms: number): void } => {
  let t = start;
  return { now: () => t, set: (ms) => (t = ms) };
};

/** Review the first card of a deck and rate it Easy, so it has a real schedule. */
const rateFirst = async (engine: Awaited<ReturnType<typeof createEngine>>, deckId: number) => {
  const run = await engine.startRun(deckId);
  await run.rate("easy");
};

const setup = async () => {
  const store = await memoryStore();
  const clock = fixedClock();
  const engine = await createEngine({ store, clock, importer: testImporter(store, clock) });
  return { store, clock, engine };
};

describe("decks", () => {
  it("starts with no decks", async () => {
    const { engine } = await setup();
    expect(await engine.listDecks()).toEqual([]);
  });

  it("makes a deck and reads it back with zero due and new", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Norsk ord");
    const list = await engine.listDecks();
    expect(list).toEqual([deck]);
    expect(deck).toMatchObject({ name: "Norsk ord", due: 0, new: 0, newPerDay: 10 });
    expect(deck.emoji).not.toBe("");
  });

  it("trims the name", async () => {
    const { engine } = await setup();
    expect((await engine.createDeck("  Go stdlib  ")).name).toBe("Go stdlib");
  });

  it("refuses an empty name", async () => {
    const { engine } = await setup();
    await expect(engine.createDeck("   ")).rejects.toThrow(/name/i);
    expect(await engine.listDecks()).toEqual([]);
  });

  it("lists decks in the order they were made", async () => {
    const { engine, clock } = await setup();
    await engine.createDeck("B");
    clock.set(clock.now() + 1000);
    await engine.createDeck("A");
    expect((await engine.listDecks()).map((d) => d.name)).toEqual(["B", "A"]);
  });

  it("stamps a deck with the clock", async () => {
    const { engine, clock } = await setup();
    const deck = await engine.createDeck("Capitals");
    expect(deck.createdAt).toBe(clock.now());
  });

  it("gives each deck its own id", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("Same");
    const b = await engine.createDeck("Same");
    expect(a.id).not.toBe(b.id);
  });

  it("keeps decks when the engine starts again on the same store", async () => {
    const { store, clock, engine } = await setup();
    await engine.createDeck("Kept");
    const again = await createEngine({ store, clock, importer: testImporter(store, clock) });
    expect((await again.listDecks()).map((d) => d.name)).toEqual(["Kept"]);
  });

  it("makes two decks at once and returns each one correctly", async () => {
    const { engine } = await setup();
    const [a, b] = await Promise.all([engine.createDeck("A"), engine.createDeck("B")]);
    expect([a.name, b.name]).toEqual(["A", "B"]);
    expect(a.id).not.toBe(b.id);
    expect((await engine.listDecks()).map((d) => d.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("rotates the cover drawing", async () => {
    const { engine } = await setup();
    const covers = [];
    for (const n of ["1", "2", "3", "4"]) covers.push((await engine.createDeck(n)).cover);
    expect(covers).toEqual(["sun", "mist", "peach", "sun"]);
  });

  it("refuses a cover the app does not know", async () => {
    const { store } = await setup();
    await expect(
      store.run("INSERT INTO deck (name, emoji, cover, new_per_day, created_at) VALUES ('x', 'x', 'nope', 1, 0)"),
    ).rejects.toThrow();
  });
});

describe("deck cards", () => {
  it("counts the cards in the deck", async () => {
    const { engine } = await setup();
    expect((await engine.createDeck("A")).cards).toBe(0);
  });
});

describe("rename", () => {
  it("renames a deck and trims the name", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Old");
    const renamed = await engine.renameDeck(deck.id, "  New name ");
    expect(renamed).toEqual({ ...deck, name: "New name" });
    expect(await engine.listDecks()).toEqual([renamed]);
  });

  it("refuses an empty name and keeps the old one", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Keep");
    await expect(engine.renameDeck(deck.id, "  ")).rejects.toThrow(/name/i);
    expect((await engine.listDecks())[0].name).toBe("Keep");
  });

  it("refuses a name over 100 characters, on rename and on create", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Keep");
    const long = "x".repeat(101);
    await expect(engine.renameDeck(deck.id, long)).rejects.toThrow(/100/);
    await expect(engine.createDeck(long)).rejects.toThrow(/100/);
    expect((await engine.createDeck("x".repeat(100))).name).toHaveLength(100);
    expect((await engine.listDecks())[0].name).toBe("Keep");
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.renameDeck(99, "x")).rejects.toThrow(/no deck/i);
  });
});

describe("cover", () => {
  it("changes the drawing and the emoji", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Pics");
    const changed = await engine.setCover(deck.id, { cover: "mist", emoji: "🔭" });
    expect(changed).toMatchObject({ id: deck.id, name: "Pics", cover: "mist", emoji: "🔭" });
    expect(await engine.listDecks()).toEqual([changed]);
  });

  it("refuses a drawing or emoji that is not built in", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Pics");
    // @ts-expect-error not a CoverId
    await expect(engine.setCover(deck.id, { cover: "nope", emoji: "🔭" })).rejects.toThrow(/cover/i);
    // @ts-expect-error not an EmojiId
    await expect(engine.setCover(deck.id, { cover: "sun", emoji: "x" })).rejects.toThrow(/emoji/i);
    expect(await engine.listDecks()).toEqual([deck]);
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.setCover(99, { cover: "sun", emoji: "📚" })).rejects.toThrow(/no deck/i);
  });
});

describe("new cards a day", () => {
  it("sets the number, zero included", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Cap");
    expect((await engine.setNewPerDay(deck.id, 25)).newPerDay).toBe(25);
    expect((await engine.setNewPerDay(deck.id, 0)).newPerDay).toBe(0);
    expect((await engine.listDecks())[0].newPerDay).toBe(0);
  });

  it.each([-1, 2.5, Number.NaN, Infinity])("refuses %s", async (n) => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Cap");
    await expect(engine.setNewPerDay(deck.id, n)).rejects.toThrow(/whole number/i);
    expect((await engine.listDecks())[0].newPerDay).toBe(10);
  });

  it("refuses a deck that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.setNewPerDay(99, 5)).rejects.toThrow(/no deck/i);
  });
});

describe("delete and undo", () => {
  it("removes a deck from the list", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    const b = await engine.createDeck("B");
    await engine.deleteDeck(a.id);
    expect(await engine.listDecks()).toEqual([b]);
  });

  it("brings the deck back exactly, in its old place", async () => {
    const { engine, clock } = await setup();
    const a = await engine.createDeck("A");
    clock.set(clock.now() + 1000);
    const b = await engine.createDeck("B");
    await engine.setNewPerDay(a.id, 3);
    await engine.setCover(a.id, { cover: "peach", emoji: "🎸" });
    const before = (await engine.listDecks())[0];
    expect(before).toMatchObject({ id: a.id, newPerDay: 3, cover: "peach" });
    await engine.deleteDeck(a.id);
    const back = await engine.undeleteDeck(a.id);
    expect(back).toEqual(before);
    expect(await engine.listDecks()).toEqual([before, b]);
  });

  it("refuses to change a deleted deck", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    await expect(engine.renameDeck(a.id, "x")).rejects.toThrow(/no deck/i);
  });

  it("refuses to delete a deck twice or one that is not there", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    await expect(engine.deleteDeck(a.id)).rejects.toThrow(/no deck/i);
    await expect(engine.deleteDeck(99)).rejects.toThrow(/no deck/i);
  });

  it("refuses to bring back a deck that was not deleted", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await expect(engine.undeleteDeck(a.id)).rejects.toThrow(/not deleted/i);
  });

  it("returns the deck it deleted", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    expect(await engine.deleteDeck(a.id)).toEqual(a);
  });

  it("keeps a deleted deck for an hour when the engine starts again", async () => {
    const { store, clock, engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    clock.set(clock.now() + 59 * 60 * 1000);
    const again = await createEngine({ store, clock, importer: testImporter(store, clock) });
    expect((await again.undeleteDeck(a.id)).name).toBe("A");
  });

  it("drops a deleted deck for good an hour after the delete", async () => {
    const { store, clock, engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.deleteDeck(a.id);
    clock.set(clock.now() + 61 * 60 * 1000);
    const again = await createEngine({ store, clock, importer: testImporter(store, clock) });
    await expect(again.undeleteDeck(a.id)).rejects.toThrow(/not deleted/i);
  });

  it("does not count deleted decks when it picks the next cover", async () => {
    const { engine } = await setup();
    const a = await engine.createDeck("A");
    await engine.createDeck("B");
    await engine.deleteDeck(a.id);
    expect((await engine.createDeck("C")).cover).toBe("mist");
  });

});

describe("cards", () => {
  const withDeck = async () => {
    const ctx = await setup();
    const deck = await ctx.engine.createDeck("Norsk ord");
    return { ...ctx, deck };
  };

  it("adds a card as new, with no due date", async () => {
    const { engine, clock, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    expect(card).toMatchObject({
      deckId: deck.id,
      front: "huske",
      back: "to remember",
      state: "new",
      due: null,
      createdAt: clock.now(),
    });
  });

  it("trims both sides", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "  huske ", back: " to remember\n" });
    expect([card.front, card.back]).toEqual(["huske", "to remember"]);
  });

  it("refuses an empty front or back", async () => {
    const { engine, deck } = await withDeck();
    await expect(engine.addCard(deck.id, { front: " ", back: "x" })).rejects.toThrow(/front/i);
    await expect(engine.addCard(deck.id, { front: "x", back: "" })).rejects.toThrow(/back/i);
    expect(await engine.listCards(deck.id)).toEqual([]);
  });

  it("refuses a deck that does not exist", async () => {
    const { engine } = await setup();
    await expect(engine.addCard(99, { front: "a", back: "b" })).rejects.toThrow();
  });

  it("refuses a deck that was deleted", async () => {
    const { engine, deck } = await withDeck();
    await engine.deleteDeck(deck.id);
    await expect(engine.addCard(deck.id, { front: "a", back: "b" })).rejects.toThrow();
    await engine.undeleteDeck(deck.id);
    expect(await engine.listCards(deck.id)).toEqual([]);
  });

  it("reads a card back by id, or null", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    expect(await engine.getCard(card.id)).toEqual(card);
    expect(await engine.getCard(card.id + 1)).toBeNull();
  });

  it("lists the cards of one deck, oldest first", async () => {
    const { engine, deck } = await withDeck();
    const other = await engine.createDeck("Other");
    await engine.addCard(deck.id, { front: "b", back: "1" });
    await engine.addCard(other.id, { front: "x", back: "2" });
    await engine.addCard(deck.id, { front: "a", back: "3" });
    expect((await engine.listCards(deck.id)).map((c) => c.front)).toEqual(["b", "a"]);
  });

  it("searches front and back, ignoring case, also for letters like Å", async () => {
    const { engine, deck } = await withDeck();
    await engine.addCard(deck.id, { front: "huske", back: "to remember" });
    await engine.addCard(deck.id, { front: "Å glede seg til", back: "to look forward to" });
    await engine.addCard(deck.id, { front: "kanskje", back: "maybe" });
    expect((await engine.listCards(deck.id, "REMEMBER")).map((c) => c.front)).toEqual(["huske"]);
    expect((await engine.listCards(deck.id, "å glede")).map((c) => c.front)).toEqual(["Å glede seg til"]);
    expect((await engine.listCards(deck.id, "to ")).map((c) => c.front)).toEqual(["huske", "Å glede seg til"]);
    expect(await engine.listCards(deck.id, "nothing")).toEqual([]);
  });

  it("treats % and _ in a search as plain text", async () => {
    const { engine, deck } = await withDeck();
    await engine.addCard(deck.id, { front: "100%", back: "all" });
    await engine.addCard(deck.id, { front: "a_b", back: "x" });
    await engine.addCard(deck.id, { front: "axb", back: "y" });
    expect((await engine.listCards(deck.id, "%")).map((c) => c.front)).toEqual(["100%"]);
    expect((await engine.listCards(deck.id, "a_b")).map((c) => c.front)).toEqual(["a_b"]);
  });

  it("takes quotes in text without trouble", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "it's \"x\"; DROP TABLE card;--", back: "ok" });
    expect((await engine.getCard(card.id))?.front).toBe("it's \"x\"; DROP TABLE card;--");
  });

  it("edits the text and keeps the schedule", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    await rateFirst(engine, deck.id);
    const rated = await engine.getCard(card.id);
    expect(rated).toMatchObject({ state: "review" });
    const edited = await engine.editCard(card.id, { front: " A ", back: "B" });
    expect(edited).toMatchObject({ id: card.id, front: "A", back: "B", state: "review", due: rated!.due });
    expect(await engine.getCard(card.id)).toEqual(edited);
  });

  it("refuses an empty edit and an unknown card", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    await expect(engine.editCard(card.id, { front: "", back: "b" })).rejects.toThrow(/front/i);
    await expect(engine.editCard(card.id + 1, { front: "a", back: "b" })).rejects.toThrow(/card/i);
    expect((await engine.getCard(card.id))?.front).toBe("a");
  });

  it("deletes a card, and undo brings it back as it was", async () => {
    const { engine, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    await rateFirst(engine, deck.id);
    const before = await engine.getCard(card.id);
    const deleted = await engine.deleteCard(card.id);
    expect(await engine.getCard(card.id)).toBeNull();
    expect(await engine.listCards(deck.id)).toEqual([]);
    expect(await deleted.undo()).toEqual(before);
    expect(await engine.getCard(card.id)).toEqual(before);
  });

  it("puts an undone card back in its old place in the list", async () => {
    const { engine, deck } = await withDeck();
    const a = await engine.addCard(deck.id, { front: "a", back: "1" });
    await engine.addCard(deck.id, { front: "b", back: "2" });
    await (await engine.deleteCard(a.id)).undo();
    expect((await engine.listCards(deck.id)).map((c) => c.front)).toEqual(["a", "b"]);
  });

  it("refuses to delete a card that is not there", async () => {
    const { engine } = await setup();
    await expect(engine.deleteCard(1)).rejects.toThrow(/card/i);
  });

  it("cannot undo into a deck that is gone", async () => {
    const { engine, store, deck } = await withDeck();
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    const deleted = await engine.deleteCard(card.id);
    await store.run("DELETE FROM deck WHERE id = ?", [deck.id]);
    await expect(deleted.undo()).rejects.toThrow();
  });

  it("counts cards and new cards in the deck list, up to new cards a day", async () => {
    const { engine, store, deck } = await withDeck();
    for (let i = 0; i < 12; i++) await engine.addCard(deck.id, { front: `f${i}`, back: "b" });
    const [listed] = await engine.listDecks();
    expect(listed).toMatchObject({ cards: 12, new: 10, due: 0 });
    await store.run("UPDATE deck SET new_per_day = 20 WHERE id = ?", [deck.id]);
    expect((await engine.listDecks())[0].new).toBe(12);
  });

  it("does not count a card that has a schedule as new", async () => {
    const { engine, deck } = await withDeck();
    await engine.addCard(deck.id, { front: "a", back: "b" });
    await engine.addCard(deck.id, { front: "c", back: "d" });
    await rateFirst(engine, deck.id);
    expect((await engine.listDecks())[0]).toMatchObject({ cards: 2, new: 1, due: 0 });
  });

  it("drops the cards of a deck that is deleted", async () => {
    const { engine, store, deck } = await withDeck();
    await engine.addCard(deck.id, { front: "a", back: "b" });
    await store.run("DELETE FROM deck WHERE id = ?", [deck.id]);
    expect(await store.all("SELECT * FROM card")).toEqual([]);
  });

  it("keeps cards when the engine starts again on the same store", async () => {
    const { store, clock, engine, deck } = await withDeck();
    await engine.addCard(deck.id, { front: "a", back: "b" });
    const again = await createEngine({ store, clock, importer: testImporter(store, clock) });
    expect((await again.listCards(deck.id)).map((c) => c.front)).toEqual(["a"]);
  });

  it("adds two cards at once and returns each one correctly", async () => {
    const { engine, deck } = await withDeck();
    const [a, b] = await Promise.all([
      engine.addCard(deck.id, { front: "a", back: "1" }),
      engine.addCard(deck.id, { front: "b", back: "2" }),
    ]);
    expect([a.front, b.front]).toEqual(["a", "b"]);
    expect(a.id).not.toBe(b.id);
  });
});

describe("notes behind cards", () => {
  /** A note with one card per `ords`. TODO(import ticket): use the real import when it exists. */
  const addNote = async (
    store: Awaited<ReturnType<typeof setup>>["store"],
    deckId: number,
    kind: string,
    fields: string[],
    ords: number[],
    type?: { names: string[]; front: string; back: string },
  ) => {
    await store.run(
      "INSERT INTO note (guid, kind, fields, field_names, mod, source) VALUES (?, ?, ?, ?, 0, ?)",
      [`g-${kind}-${fields[0]}`, kind, JSON.stringify(fields), JSON.stringify(type?.names ?? []), type ? JSON.stringify({ templates: [{ front: type.front, back: type.back }] }) : null],
    );
    const [{ id }] = await store.all<{ id: number }>("SELECT id FROM note WHERE guid = ?", [`g-${kind}-${fields[0]}`]);
    const ids: number[] = [];
    for (const ord of ords) {
      const [row] = await store.all<{ id: number }>(
        "INSERT INTO card (deck_id, note_id, ord, created_at) VALUES (?, ?, ?, 0) RETURNING id",
        [deckId, id, ord],
      );
      ids.push(row.id);
    }
    return ids;
  };
  const noteCount = async (store: Awaited<ReturnType<typeof setup>>["store"]) =>
    (await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM note"))[0].n;

  it("shows the second card of a two-way note the other way round", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const [a, b] = await addNote(store, deck.id, "reversed", ["hund", "dog"], [0, 1]);
    expect(await engine.getCard(a)).toMatchObject({ front: "hund", back: "dog", linked: true, kind: "reversed" });
    expect(await engine.getCard(b)).toMatchObject({ front: "dog", back: "hund", linked: true });
  });

  it("changes both cards of a two-way note with one edit", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const [a, b] = await addNote(store, deck.id, "reversed", ["hund", "dog"], [0, 1]);
    await engine.editCard(b, { front: "puppy", back: "valp" });
    expect(await engine.getCard(a)).toMatchObject({ front: "valp", back: "puppy" });
    expect(await engine.getCard(b)).toMatchObject({ front: "puppy", back: "valp" });
  });

  it("makes a card from banki a one-card note that is not linked", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    expect(card).toMatchObject({ linked: false, kind: "basic" });
    expect(await store.all("SELECT kind, guid FROM note")).toEqual([{ kind: "basic", guid: expect.stringMatching(/.{8,}/) }]);
  });

  it("gives each new card its own guid", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    await engine.addCard(deck.id, { front: "a", back: "b" });
    await engine.addCard(deck.id, { front: "a", back: "b" });
    expect(await noteCount(store)).toBe(2);
  });

  it("removes the note with its last card, and Undo brings both back", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    const deleted = await engine.deleteCard(card.id);
    expect(await noteCount(store)).toBe(0);
    expect(await deleted.undo()).toEqual(card);
    expect(await noteCount(store)).toBe(1);
  });

  it("keeps the note while another card needs it", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const [a, b] = await addNote(store, deck.id, "reversed", ["hund", "dog"], [0, 1]);
    const first = await engine.deleteCard(a);
    expect(await noteCount(store)).toBe(1);
    expect(await engine.getCard(b)).toMatchObject({ linked: false });
    const second = await engine.deleteCard(b);
    expect(await noteCount(store)).toBe(0);
    await second.undo();
    await first.undo();
    expect(await noteCount(store)).toBe(1);
    expect(await engine.getCard(a)).toMatchObject({ front: "hund", linked: true });
    expect(await engine.getCard(b)).toMatchObject({ front: "dog", linked: true });
  });

  it("drops the notes of a deck that is deleted for good", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    await engine.addCard(deck.id, { front: "a", back: "b" });
    await store.run("DELETE FROM deck WHERE id = ?", [deck.id]);
    expect(await noteCount(store)).toBe(0);
  });

  it("reads a cloze card but does not edit it", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const [id] = await addNote(store, deck.id, "cloze", ["A {{c1::b}}", ""], [0]);
    expect(await engine.getCard(id)).toMatchObject({ kind: "cloze" });
    await expect(engine.editCard(id, { front: "x", back: "y" })).rejects.toThrow(/cannot edit/i);
  });

  it("reads a cloze from the field the template names, and the extras the answer shows", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const type = {
      names: ["Source", "Sentence", "Note"],
      front: "{{cloze:Sentence}}",
      back: "{{cloze:Sentence}}<br>{{Note}} {{Source}} {{FrontSide}}",
    };
    const [id] = await addNote(store, deck.id, "cloze", ["a book", "A {{c1::cat}} sat", "on a mat"], [0], type);
    expect(await engine.getCard(id)).toMatchObject({
      front: expect.stringContaining("A <span"),
      back: 'A <span class="cloze">cat</span> sat<div class="cloze-extra">on a mat</div><div class="cloze-extra">a book</div>',
    });
  });

  it("shows no extra for a cloze type whose answer shows no other field", async () => {
    const { engine, store } = await setup();
    const deck = await engine.createDeck("D");
    const type = { names: ["Text", "Back Extra"], front: "{{cloze:Text}}", back: "{{cloze:Text}}" };
    const [id] = await addNote(store, deck.id, "cloze", ["A {{c1::cat}}", "hidden"], [0], type);
    expect((await engine.getCard(id))?.back).toBe('A <span class="cloze">cat</span>');
  });
});

describe("cards in a deleted deck", () => {
  it("cannot be read, listed, counted, edited or deleted, and come back with the deck", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("D");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    await engine.deleteDeck(deck.id);
    expect(await engine.getCard(card.id)).toBeNull();
    expect(await engine.listCards(deck.id)).toEqual([]);
    expect(await engine.countCards(deck.id)).toBe(0);
    await expect(engine.editCard(card.id, { front: "x", back: "y" })).rejects.toThrow(/card/i);
    await expect(engine.deleteCard(card.id)).rejects.toThrow(/card/i);
    await engine.undeleteDeck(deck.id);
    expect(await engine.getCard(card.id)).toMatchObject({ front: "a" });
  });

  it("cannot get a card back by Undo while the deck is deleted", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("D");
    const card = await engine.addCard(deck.id, { front: "a", back: "b" });
    const deleted = await engine.deleteCard(card.id);
    await engine.deleteDeck(deck.id);
    await expect(deleted.undo()).rejects.toThrow(/deck/i);
    await engine.undeleteDeck(deck.id);
    expect(await engine.listCards(deck.id)).toEqual([]);
    await deleted.undo();
    expect(await engine.getCard(card.id)).toMatchObject({ front: "a" });
  });
});

describe("paging and counting", () => {
  it("pages by card id and counts the matches", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("D");
    for (let i = 1; i <= 5; i++) await engine.addCard(deck.id, { front: `f${i}`, back: i % 2 ? "odd" : "even" });
    const first = await engine.listCards(deck.id, "", { limit: 2 });
    const second = await engine.listCards(deck.id, "", { after: first[1].id, limit: 2 });
    const third = await engine.listCards(deck.id, "", { after: second[1].id, limit: 2 });
    expect([...first, ...second, ...third].map((c) => c.front)).toEqual(["f1", "f2", "f3", "f4", "f5"]);
    expect(third).toHaveLength(1);
    expect(await engine.countCards(deck.id)).toBe(5);
    expect(await engine.countCards(deck.id, "ODD")).toBe(3);
    expect((await engine.listCards(deck.id, "odd", { limit: 2 })).map((c) => c.front)).toEqual(["f1", "f3"]);
  });
});
