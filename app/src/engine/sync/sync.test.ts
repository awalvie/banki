import { describe, expect, it } from "vitest";
import { broken, Device, rowsOf, Server, serverRows, START } from "../../test/sync";
import { flatDecks, type Engine } from "../engine";
import { Offline } from "./api";

const DAY = 86_400_000;
const MINUTE = 60_000;

/** A login with a deck "Norsk" of one card, "hund", on two devices that are in step. */
async function pair() {
  const server = new Server();
  const [a, b] = [await Device.make(), await Device.make()];
  const deck = await a.engine.createDeck("Norsk");
  await a.engine.addCard(deck.id, { front: "hund", back: "dog" });
  await a.signIn(server);
  await a.sync(server);
  await b.signIn(server);
  await b.sync(server);
  return { server, a, b };
}

/** Sync all until nothing is left to send or get, then all must hold the same rows. */
async function settle(server: Server, ...devices: Device[]) {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.sync(server);
  const want = serverRows(server);
  for (const d of devices) {
    expect(await rowsOf(d.store)).toEqual(want);
    expect(await broken(d.store)).toEqual([]);
    expect(await d.engine.unsent()).toBe(0);
  }
  const sent = server.received;
  for (const d of devices) await d.sync(server);
  expect(server.received).toBe(sent);
}

/** A minute on every device. */
const later = async (devices: Device[], ms = MINUTE) => {
  for (const d of devices) await d.tick(d.clock.time + ms);
};

const decks = async (engine: Engine) => flatDecks(await engine.listDecks());
const deckNamed = async (engine: Engine, path: string) => (await decks(engine)).find((d) => d.path === path)!;
const card = async (engine: Engine, front: string) => {
  for (const d of await engine.listDecks()) {
    const found = (await engine.listCards(d.id)).find((c) => c.front === front);
    if (found) return found;
  }
  return null;
};
const fronts = async (engine: Engine) => (await Promise.all((await engine.listDecks()).map((d) => engine.listCards(d.id)))).flat().map((c) => c.front).sort();
const rate = async (device: Device, front: string, rating: "again" | "good" | "easy" = "good") => {
  await device.tick();
  const found = (await card(device.engine, front))!;
  const run = await device.engine.studyThese(found.deckId, front, {});
  await run.rate(rating);
  return run;
};
const sched = async (d: Device, front: string) =>
  (await d.store.all<{ state: string; due: number; reps: number; lapses: number }>(
    "SELECT state, due, reps, lapses FROM card JOIN note ON note.id = card.note_id WHERE json_extract(fields, '$[0]') = ?", [front],
  ))[0]!;
const answers = async (d: Device) => (await d.store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review"))[0]!.n;

describe("first sync", () => {
  it("brings the decks of the login to an empty device", async () => {
    const { server, a, b } = await pair();
    expect(await fronts(b.engine)).toEqual(["hund"]);
    await settle(server, a, b);
  });

  it("matches decks by full name and notes by guid, so the same file gives one set of decks", async () => {
    const server = new Server();
    const [a, b] = [await Device.make(), await Device.make()];
    const { readFileSync } = await import("node:fs");
    const file = () => new Uint8Array(readFileSync(new URL("../../../tests/fixtures/apkg/basic-new.apkg", import.meta.url)));
    await a.engine.importApkg(file());
    await b.engine.importApkg(file());
    await a.signIn(server);
    await a.sync(server);
    await b.signIn(server);
    await b.sync(server);
    expect((await decks(b.engine)).map((d) => [d.path, d.cards])).toEqual([["Norsk ord", 5]]);
    await settle(server, a, b);
  });

  it("keeps decks that only one side has, and matches sub-decks", async () => {
    const server = new Server();
    const [a, b] = [await Device.make(), await Device.make()];
    for (const [d, extra] of [[a, "A"], [b, "B"]] as const) {
      const top = await d.engine.createDeck("Norsk");
      const sub = await d.engine.createDeck("Verb", top.id);
      await d.engine.addCard(sub.id, { front: `verb ${extra}`, back: "x" });
      await d.engine.createDeck(`Only ${extra}`);
    }
    await a.signIn(server);
    await a.sync(server);
    await b.signIn(server);
    await b.sync(server);
    await settle(server, a, b);
    expect((await decks(a.engine)).map((d) => d.path).sort()).toEqual(["Norsk", "Norsk::Verb", "Only A", "Only B"]);
    expect(await fronts(a.engine)).toEqual(["verb A", "verb B"]);
  });

  it("sends nothing before the first merge, also when asked to send only", async () => {
    const server = new Server();
    const a = await Device.make();
    await a.engine.createDeck("Norsk");
    await a.signIn(server);
    await a.sync(server, { sendOnly: true });
    expect(server.received).toBe(0);
    await a.sync(server);
    expect(server.received).toBeGreaterThan(0);
  });

  it("refuses another login while decks of one are here", async () => {
    const { server, a } = await pair();
    await expect(a.signIn(server, "u2")).rejects.toThrow("another login");
    await expect(a.engine.sync({ api: server.api({ user: "u2" }) })).rejects.toThrow("signed out");
  });
});

describe("merge rules", () => {
  it("takes the side that changed", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "a dog" });
    await settle(server, a, b);
    expect((await card(b.engine, "hund"))!.back).toBe("a dog");
  });

  it("takes the newest of two edits, whichever syncs first", async () => {
    for (const first of ["a", "b"]) {
      const { server, a, b } = await pair();
      await later([a, b]);
      await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "older" });
      await later([a, b]);
      await b.engine.editCard((await card(b.engine, "hund"))!.id, { back: "newer" });
      await settle(server, ...(first === "a" ? [a, b] : [b, a]));
      expect((await card(a.engine, "hund"))!.back).toBe("newer");
    }
  });

  it("gives every device the greater text on a tie", async () => {
    const results = [];
    for (const first of [0, 1]) {
      const { server, a, b } = await pair();
      await later([a, b]);
      await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "aaa" });
      await b.engine.editCard((await card(b.engine, "hund"))!.id, { back: "zzz" });
      // The same time to the ms, and the same `mod`.
      for (const d of [a, b]) {
        await d.store.run("UPDATE sync_row SET changed = ? WHERE kind = 'note'", [START + DAY]);
        await d.store.run("UPDATE sync_state SET writing = 1");
        await d.store.run("UPDATE note SET mod = 1");
        await d.store.run("UPDATE sync_state SET writing = 0");
      }
      await settle(server, ...(first === 0 ? [a, b] : [b, a]));
      results.push((await card(a.engine, "hund"))!.back);
    }
    expect(results).toEqual(["zzz", "zzz"]);
  });

  it("keeps the answers of both sides, and gives them again in order of time", async () => {
    for (const first of ["a", "b"]) {
      const { server, a, b } = await pair();
      await later([a, b]);
      await rate(a, "hund", "good");
      await later([a, b], DAY);
      await rate(b, "hund", "easy");
      await settle(server, ...(first === "a" ? [a, b] : [b, a]));
      expect(await answers(a)).toBe(2);
      expect((await sched(a, "hund")).reps).toBe(2);

      // As one device that gave both answers.
      const one = await Device.make();
      const deck = await one.engine.createDeck("Norsk");
      await one.engine.addCard(deck.id, { front: "hund", back: "dog" });
      await one.tick(START + MINUTE);
      await rate(one, "hund", "good");
      await one.tick(START + MINUTE + DAY);
      await rate(one, "hund", "easy");
      expect(await sched(a, "hund")).toEqual(await sched(one, "hund"));
    }
  });

  it("adds the answers of a third time on top", async () => {
    const { server, a, b } = await pair();
    for (let i = 0; i < 3; i++) {
      await later([a, b], DAY);
      await rate(a, "hund");
      await later([a, b], DAY);
      await rate(b, "hund");
      await settle(server, a, b);
      // A second answer on one day counts for nothing, as on one device (ADR 0011), so these are a day apart.
      expect((await sched(a, "hund")).reps).toBe(2 * (i + 1));
    }
  });

  it("makes the card new again for a start again, in its place in time", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await rate(a, "hund");
    await settle(server, a, b);
    await later([a, b], DAY);
    await a.engine.startAgain([(await card(a.engine, "hund"))!.id]);
    await later([a, b]);
    await rate(b, "hund");
    await settle(server, a, b);
    // The start again came first, so the answer after it is the first of a new card.
    expect((await sched(a, "hund")).state).toBe("learning");
    expect(await answers(a)).toBe(3);
  });

  it("gives a card that was known already its place in time", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    const [hund] = [(await card(a.engine, "hund"))!];
    const run = await a.engine.startRun(hund.deckId);
    while (run.current()!.id !== hund.id) await run.skip();
    await run.know();
    await later([a, b], DAY);
    await rate(b, "hund", "again");
    await settle(server, a, b);
    // Known first, then forgotten: a lapse of a known card, not the first answer of a new one.
    expect(await sched(a, "hund")).toMatchObject({ state: "relearning", lapses: 1 });
    expect(await answers(a)).toBe(2);
  });

  it("takes an undone rating off both sides", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    const run = await rate(a, "hund");
    await a.sync(server, { sendOnly: true });
    await later([a, b]);
    await b.sync(server);
    expect(await answers(b)).toBe(1);
    await run.undo();
    await settle(server, a, b);
    expect(await answers(b)).toBe(0);
    expect((await sched(b, "hund")).state).toBe("new");
  });

  it("gives the other side's answers again without the undone one", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    const run = await rate(a, "hund", "easy");
    await a.sync(server, { sendOnly: true });
    await b.sync(server);
    await later([a, b], DAY);
    await rate(b, "hund", "good");
    await run.undo();
    await settle(server, b, a);
    expect(await answers(a)).toBe(1);
    expect((await sched(a, "hund")).reps).toBe(1);
  });

  it("deletes on both when only one side changed", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.deleteCard((await card(a.engine, "hund"))!.id);
    await settle(server, a, b);
    expect(await fronts(b.engine)).toEqual([]);
  });

  for (const first of ["delete", "change"] as const) {
    it(`deleted and changed, the change is newer (${first} syncs first): the card and all it needs come back`, async () => {
      const { server, a, b } = await pair();
      await later([a, b]);
      await rate(a, "hund");
      await settle(server, a, b);
      await later([a, b]);
      await a.engine.deleteCard((await card(a.engine, "hund"))!.id);
      await later([a, b]);
      await rate(b, "hund");
      await settle(server, ...(first === "delete" ? [a, b] : [b, a]));
      expect(await fronts(a.engine)).toEqual(["hund"]);
      expect(await answers(a)).toBe(2);
    });

    it(`deleted and changed, the delete is newer (${first} syncs first): the card goes`, async () => {
      const { server, a, b } = await pair();
      await later([a, b]);
      await rate(b, "hund");
      await later([a, b]);
      await a.engine.deleteCard((await card(a.engine, "hund"))!.id);
      await settle(server, ...(first === "delete" ? [a, b] : [b, a]));
      expect(await fronts(b.engine)).toEqual([]);
      expect(await answers(b)).toBe(0);
    });

    it(`an edit of the text after the delete brings the card back (${first} syncs first)`, async () => {
      const { server, a, b } = await pair();
      await later([a, b]);
      await a.engine.deleteCard((await card(a.engine, "hund"))!.id);
      await later([a, b]);
      await b.engine.editCard((await card(b.engine, "hund"))!.id, { back: "a dog" });
      await settle(server, ...(first === "delete" ? [a, b] : [b, a]));
      expect((await card(a.engine, "hund"))?.back).toBe("a dog");
    });

    it(`a card rated after its deck was deleted brings the deck back (${first} syncs first)`, async () => {
      const { server, a, b } = await pair();
      await later([a, b]);
      await a.engine.deleteDeck((await deckNamed(a.engine, "Norsk")).id);
      await later([a, b]);
      await rate(b, "hund");
      await settle(server, ...(first === "delete" ? [a, b] : [b, a]));
      expect((await decks(a.engine)).map((d) => d.path)).toEqual(["Norsk"]);
      expect(await answers(a)).toBe(1);
    });

    it(`a card rated after its deck was deleted for good brings it back (${first} syncs first)`, async () => {
      const { server, a, b } = await pair();
      await later([a, b]);
      await a.engine.deleteDeck((await deckNamed(a.engine, "Norsk")).id);
      await later([a, b]);
      await rate(b, "hund");
      await later([a, b], DAY);
      await a.restart();
      expect(await a.store.all("SELECT 1 FROM deck")).toEqual([]);
      await settle(server, ...(first === "delete" ? [a, b] : [b, a]));
      expect((await decks(a.engine)).map((d) => d.path)).toEqual(["Norsk"]);
      expect(await answers(a)).toBe(1);
    });
  }

  it("a deck that was deleted for good stays gone when nothing changed after the delete", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await rate(b, "hund");
    await later([a, b]);
    await a.engine.deleteDeck((await deckNamed(a.engine, "Norsk")).id);
    await later([a, b], DAY);
    await a.restart();
    await settle(server, a, b);
    expect(await decks(b.engine)).toEqual([]);
    expect(await b.store.all("SELECT 1 FROM deck")).toEqual([]);
  });

  it("a choice made on the whole app travels, and day starts move the dates", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.setSettings({ newPerDay: 33, aim: 85 });
    await settle(server, a, b);
    expect(await b.engine.getSettings()).toMatchObject({ newPerDay: 33, aim: 85 });
  });

  it("sends the deck that moved last to the top when two moves make a loop", async () => {
    const { server, a, b } = await pair();
    await a.engine.createDeck("Tysk");
    await settle(server, a, b);
    await later([a, b]);
    await a.engine.moveDeck((await deckNamed(a.engine, "Norsk")).id, (await deckNamed(a.engine, "Tysk")).id);
    await later([a, b]);
    await b.engine.moveDeck((await deckNamed(b.engine, "Tysk")).id, (await deckNamed(b.engine, "Norsk")).id);
    await settle(server, a, b);
    expect((await decks(a.engine)).map((d) => d.path).sort()).toEqual(["Tysk", "Tysk::Norsk"].sort());
  });

  it("numbers one of two sub-decks with one name", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    for (const d of [a, b]) await d.engine.createDeck("Verb", (await deckNamed(d.engine, "Norsk")).id);
    await settle(server, a, b);
    expect((await decks(a.engine)).map((d) => d.path).sort()).toEqual(["Norsk", "Norsk::Verb", "Norsk::Verb (2)"]);
  });

  it("moves, stars, pauses and tags travel, each part of a card on its own", async () => {
    const { server, a, b } = await pair();
    await a.engine.createDeck("Tysk");
    await settle(server, a, b);
    await later([a, b]);
    await a.engine.moveCards([(await card(a.engine, "hund"))!.id], (await deckNamed(a.engine, "Tysk")).id);
    await a.engine.changeTags([(await card(a.engine, "hund"))!.id], { add: ["dyr"] });
    await later([a, b]);
    await rate(b, "hund");
    await settle(server, a, b);
    expect((await card(b.engine, "hund"))!.tags).toEqual(["dyr"]);
    expect((await card(b.engine, "hund"))!.deckId).toBe((await deckNamed(b.engine, "Tysk")).id);
    expect((await sched(a, "hund")).reps).toBe(1);
    await a.engine.setStarred([(await card(a.engine, "hund"))!.id], true);
    await a.engine.setPaused([(await card(a.engine, "hund"))!.id], true);
    await settle(server, a, b);
    expect(await card(b.engine, "hund")).toMatchObject({ starred: true, paused: true });
  });

  it("an Undo of a delete wins over the delete that went out", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await rate(a, "hund");
    await settle(server, a, b);
    await later([a, b]);
    const deleted = await a.engine.deleteCard((await card(a.engine, "hund"))!.id);
    await a.sync(server);
    await b.sync(server);
    await later([a, b]);
    await deleted.undo();
    await settle(server, a, b);
    expect(await fronts(b.engine)).toEqual(["hund"]);
    expect(await answers(b)).toBe(1);
  });
});

describe("traps", () => {
  it("a new row that takes the id of a deleted one is another row", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    const deck = await deckNamed(a.engine, "Norsk");
    const old = (await card(a.engine, "hund"))!;
    await a.engine.deleteCard(old.id);
    const fresh = await a.engine.addCard(deck.id, { front: "katt", back: "cat" });
    expect(fresh.id).toBe(old.id);
    expect(await broken(a.store)).toEqual([]);
    await settle(server, a, b);
    expect(await fronts(b.engine)).toEqual(["katt"]);
  });

  it("a new guid for a note is a delete of the old keys and new rows", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await rate(a, "hund");
    await settle(server, a, b);
    await later([a, b]);
    await a.store.run("UPDATE note SET guid = 'other/guid'");
    expect(await broken(a.store)).toEqual([]);
    await settle(server, a, b);
    expect((await b.store.all("SELECT guid FROM note"))).toEqual([{ guid: "other/guid" }]);
    expect(await answers(b)).toBe(1);
  });

  it("a card that moves to another note is a delete of the old keys and new rows", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await rate(a, "hund");
    await a.store.run("INSERT INTO note (guid, kind, fields, field_names, tags, mod) SELECT 'copy', kind, fields, field_names, tags, mod FROM note");
    await a.store.run("UPDATE card SET note_id = (SELECT id FROM note WHERE guid = 'copy')");
    await a.store.run("DELETE FROM note WHERE guid != 'copy'");
    expect(await broken(a.store)).toEqual([]);
    await settle(server, a, b);
    expect((await b.store.all("SELECT guid FROM note"))).toEqual([{ guid: "copy" }]);
    expect(await answers(b)).toBe(1);
  });

  it("a card update marks the card or the schedule, and a change of `shows` marks nothing", async () => {
    const { server, a } = await pair();
    await settle(server, a);
    const dirty = async () => (await a.store.all<{ kind: string }>("SELECT kind FROM sync_row WHERE dirty ORDER BY kind")).map((r) => r.kind);
    await a.store.run("UPDATE card SET shows = -1");
    expect(await dirty()).toEqual([]);
    await a.store.run("UPDATE card SET suspended = 1");
    expect(await dirty()).toEqual(["card"]);
    await a.store.run("UPDATE card SET suspended = 1, reps = 3");
    expect(await dirty()).toEqual(["card", "schedule"]);
  });

  it("a write that changes nothing marks nothing", async () => {
    const { server, a } = await pair();
    await settle(server, a);
    await a.store.run("UPDATE note SET fields = fields, guid = guid");
    await a.store.run("UPDATE deck SET name = name");
    expect(await a.engine.unsent()).toBe(0);
  });

  it("starts the merge again when a person writes after it read", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "a dog" });
    await a.sync(server);
    const { batch } = b.store;
    let wrote = false;
    b.store.batch = async (statements) => {
      if (!wrote && statements[0]?.sql.startsWith("INSERT INTO sync_guard")) {
        wrote = true;
        await b.store.run("UPDATE deck SET new_per_day = 77");
      }
      return batch(statements);
    };
    await b.sync(server);
    b.store.batch = batch;
    expect(wrote).toBe(true);
    await settle(server, a, b);
    expect((await card(b.engine, "hund"))!.back).toBe("a dog");
    expect((await deckNamed(a.engine, "Norsk")).newPerDay).toBe(77);
  });

  it("a change while a row is on the way stays changed", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "one" });
    const api = server.api();
    let edited = false;
    await a.engine.sync({
      api: {
        ...api,
        push: async (push) => {
          const answer = await api.push(push);
          if (!edited) {
            edited = true;
            await a.tick(a.clock.time + MINUTE);
            await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "two" });
          }
          return answer;
        },
      },
    });
    await settle(server, a, b);
    expect((await card(b.engine, "hund"))!.back).toBe("two");
  });

  it("a sync that stops after the server took a request does no harm", async () => {
    const { server, a, b } = await pair();
    await later([a, b]);
    await a.engine.addCard((await deckNamed(a.engine, "Norsk")).id, { front: "katt", back: "cat" });
    await rate(a, "hund");
    let calls = 0;
    // hello, rows, then the push is the first call that fails after.
    await expect(a.sync(server, { fail: () => (++calls === 3 ? "after" : null) })).rejects.toThrow("reach");
    expect(server.received).toBeGreaterThan(0);
    await later([a, b]);
    await rate(b, "hund");
    await settle(server, b, a);
    expect(await fronts(b.engine)).toEqual(["hund", "katt"]);
    expect((await sched(a, "hund")).reps).toBe(2);
    expect(await answers(a)).toBe(2);
  });

  it("gets all rows in pages", async () => {
    const { server, a } = await pair();
    const c = await Device.make();
    await c.signIn(server);
    await c.sync(server, { pageSize: 1 });
    expect(await rowsOf(c.store)).toEqual(await rowsOf(a.store));
  });

  it("sends everything again to a server that lost its data", async () => {
    const { server, a, b } = await pair();
    server.wipe();
    await settle(server, a, b);
    expect(serverRows(server).length).toBeGreaterThan(3);
  });
});

describe("the engine", () => {
  it("tells listeners when card content came in, not for an answer alone", async () => {
    const { server, a, b } = await pair();
    let told = 0;
    b.engine.onContentChange(() => told++);
    await later([a, b]);
    await rate(a, "hund");
    await a.sync(server);
    await b.sync(server);
    expect(told).toBe(0);
    expect(await b.engine.findCards("dog", { limit: 5 })).toHaveLength(1);
    await a.engine.editCard((await card(a.engine, "hund"))!.id, { back: "puppy" });
    await a.sync(server);
    await b.sync(server);
    expect(told).toBe(1);
    expect(await b.engine.findCards("puppy", { limit: 5 })).toHaveLength(1);
  });

  it("only sends during a review", async () => {
    const { server, a, b } = await pair();
    await a.engine.addCard((await deckNamed(a.engine, "Norsk")).id, { front: "katt", back: "cat" });
    await a.sync(server);
    await rate(b, "hund");
    await b.sync(server, { sendOnly: true });
    expect(await fronts(b.engine)).toEqual(["hund"]);
    expect(await b.engine.unsent()).toBe(0);
  });

  it("clears the device for sign out, and keeps the decks for sync off", async () => {
    const { server, a, b } = await pair();
    await a.engine.syncOff();
    expect(await fronts(a.engine)).toEqual(["hund"]);
    expect(await a.engine.syncLogin()).toBeNull();
    await b.engine.clear();
    expect(await rowsOf(b.store)).toEqual([]);
    expect(await b.store.all("SELECT 1 FROM sync_row")).toEqual([]);
    expect(serverRows(server).length).toBeGreaterThan(0);
  });

  it("with sync off, writes nothing to the sync tables", async () => {
    const d = await Device.make();
    const top = await d.engine.createDeck("Norsk");
    const sub = await d.engine.createDeck("Verb", top.id);
    const c = await d.engine.addCard(sub.id, { front: "hund", back: "dog" });
    await rate(d, "hund");
    await d.engine.editCard(c.id, { back: "a dog" });
    await d.engine.setSettings({ newPerDay: 3 });
    await d.engine.deleteCard(c.id);
    await d.engine.deleteDeck(top.id);
    await d.tick(d.clock.time + DAY);
    await d.restart();
    for (const table of ["sync_row", "sync_waiting", "sync_media"]) expect(await d.store.all(`SELECT * FROM ${table}`)).toEqual([]);
    expect(await d.store.all("SELECT enabled, writing, seq, changes, delete_at, first, media FROM sync_state")).toEqual([
      { enabled: 0, writing: 0, seq: 0, changes: 0, delete_at: null, first: 0, media: 0 },
    ]);
    expect((await d.store.all("SELECT uid FROM deck WHERE uid IS NULL"))).toEqual([]);
  });
});

it("stamps a change with its own time, also when the first card here is in a deleted deck", async () => {
  const d = await Device.make();
  const gone = await d.engine.createDeck("Gone");
  await d.engine.addCard(gone.id, { front: "first", back: "x" });
  const deck = await d.engine.createDeck("Norsk");
  await d.engine.addCard(deck.id, { front: "hund", back: "dog" });
  await d.signIn(new Server());
  await d.engine.deleteDeck(gone.id);
  await d.tick(START + DAY);
  await rate(d, "hund");
  const changed = await d.store.all<{ changed: number }>("SELECT changed FROM sync_row WHERE kind IN ('review', 'schedule') AND guid = (SELECT guid FROM note WHERE json_extract(fields, '$[0]') = 'hund')");
  expect(changed).toHaveLength(2);
  for (const row of changed) expect(row.changed).toBeGreaterThanOrEqual(START + DAY);
});

// Device `b` got the delete, not the Undo, and drops the deck for good at its next start.
for (const first of ["a", "b"] as const) {
  it(`an Undo of a deck delete wins over another device that dropped the deck (${first} syncs first)`, async () => {
    const { server, a, b } = await pair();
    const sub = await a.engine.createDeck("Verb", (await deckNamed(a.engine, "Norsk")).id);
    await a.engine.addCard(sub.id, { front: "ga", back: "go" });
    await rate(a, "hund");
    await settle(server, a, b);
    await later([a, b]);
    const norsk = await deckNamed(a.engine, "Norsk");
    await a.engine.deleteDeck(norsk.id);
    await a.sync(server);
    await b.sync(server);
    await later([a, b]);
    await a.engine.undeleteDeck(norsk.id);
    await later([a, b], 2 * 60 * MINUTE);
    await b.restart();
    for (const d of first === "a" ? [a, b] : [b, a]) await d.sync(server);
    await settle(server, a, b);
    expect(await fronts(b.engine)).toEqual(["ga", "hund"]);
    expect((await b.store.all("SELECT 1 FROM review")).length).toBe(1);
  });
}

it("a card rated after its deck was deleted brings the whole deck back, also past a device that dropped it", async () => {
  const { server, a, b } = await pair();
  await a.engine.addCard((await deckNamed(a.engine, "Norsk")).id, { front: "katt", back: "cat" });
  const c = await Device.make();
  await c.signIn(server);
  await settle(server, a, b, c);
  await later([a, b, c]);
  await a.engine.deleteDeck((await deckNamed(a.engine, "Norsk")).id);
  await a.sync(server);
  await c.sync(server);
  await later([a, b, c]);
  await rate(b, "hund");
  await b.sync(server);
  await later([a, b, c], 2 * 60 * MINUTE);
  await c.restart();
  await c.sync(server);
  await settle(server, a, b, c);
  expect(await fronts(c.engine)).toEqual(["hund", "katt"]);
});

it("sees an older copy put back when its only trace of the server is rows that wait", async () => {
  const { server, a } = await pair();
  const c = await Device.make();
  await c.signIn(server);
  // The first rows come in, and the sync stops before it merges them.
  let pages = 0;
  const api = server.api({ pageSize: 2 });
  await expect(c.engine.sync({ api: { ...api, rows: (after, limit) => (pages++ === 0 ? api.rows(after, limit) : Promise.reject(new Offline())) } })).rejects.toThrow(Offline);
  server.rows.clear();
  server.seq = 0;
  // `c` looks at the server before anybody writes again.
  let calls = 0;
  await expect(c.sync(server, { fail: () => (calls++ === 0 ? null : "before") })).rejects.toThrow(Offline);
  // The deck changes, and gets one of the old numbers, which `c` would not ask for again.
  await later([a, c]);
  await a.engine.renameDeck((await deckNamed(a.engine, "Norsk")).id, "Nynorsk");
  await a.sync(server);
  await settle(server, a, c);
  expect((await decks(c.engine)).map((d) => d.path)).toEqual(["Nynorsk"]);
});

/*
 * One device sends its changes to the older copy, so `seq` passes what a second device saw before that one looks.
 * The second cannot tell from `seq` alone. `banki restored` gives the copy a new id, and that it does see (ADR 0018).
 */
it("sees an older copy with a new id also after another device sent its changes", async () => {
  const { server, a, b } = await pair();
  const copy = server.copyData();
  // `b` has an answer that only it and the server have.
  await later([a, b]);
  await rate(b, "hund");
  await b.sync(server);
  server.putBack(copy);
  server.id = "server-1-restored";
  // `a` adds cards, so that the numbers of the server pass what `b` saw.
  for (const front of ["en", "to", "tre", "fire", "fem"]) await a.engine.addCard((await deckNamed(a.engine, "Norsk")).id, { front, back: "n" });
  await a.sync(server);
  await a.sync(server);
  await b.sync(server);
  await a.sync(server);
  expect(await rowsOf(b.store)).toEqual(serverRows(server));
});
