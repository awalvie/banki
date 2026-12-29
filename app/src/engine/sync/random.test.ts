/*
 * Three devices do real engine actions and sync at random, with clocks that differ and requests that fail. At the
 * end all must hold the same rows as the server, and no answer may be lost. `SYNC_SEEDS=200` runs more seeds,
 * `SYNC_FROM` is the first of them, `SYNC_SEED=17` runs one and
 * `SYNC_STEPS` sets how long each run is.
 */
import { describe, expect, it, vi } from "vitest";
import { apkg } from "../../test/apkg";
import { broken, Device, rowsOf, Server, serverRows, START } from "../../test/sync";
import { sha256Hex } from "../crypto";
import { flatDecks, type Card } from "../engine";
import { namesInUse } from "../media";
import type { Run } from "../review";

const SEEDS = Number(process.env.SYNC_SEEDS ?? 20);
const ONE = process.env.SYNC_SEED;
const FROM = Number(process.env.SYNC_FROM ?? 1);
const STEPS = Number(process.env.SYNC_STEPS ?? 90);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** mulberry32 */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Errors that an action on a thing that just went is allowed to give. */
const EXPECTED = /not there|no deck|no card|inside itself|cannot|was not deleted|already|needs a|imported|not put back/i;

async function session(seed: number) {
  const rnd = random(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const one = <T>(list: T[]): T | undefined => list[int(list.length)];
  const some = <T>(list: T[]) => list.filter(() => rnd() < 0.3).slice(0, 4);

  // The same guids in each run of a seed, so a failed seed fails again.
  let made = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`);

  const server = new Server();
  let time = START;
  const devices = [await Device.make(0), await Device.make(int(2 * HOUR) - HOUR), await Device.make(int(2 * DAY) - DAY)];
  /** Per device: things to take back later, and the runs that can undo a rating. */
  const undos = devices.map(() => [] as (() => Promise<unknown>)[]);
  const runs = devices.map(() => null as { run: Run; times: number[] } | null);

  /** Each answer given, by its time, with the key of its card. */
  const given = new Map<number, string>();
  const takenBack = new Set<number>();
  /** Keys of cards that were deleted, or got a new key, at some time: their answers can go. */
  const mayGo = new Set<string>();
  /** The uids of the decks each card was in or under at some time, and of the decks that were deleted. */
  const under = new Map<string, Set<string>>();
  const deletedDecks = new Set<string>();
  const watch = async (d: Device) => {
    const rows = await d.store.all<{ key: string; uid: string }>(
      `WITH RECURSIVE up(card, deck) AS (SELECT id, deck_id FROM card UNION SELECT up.card, deck.parent_id FROM deck JOIN up ON deck.id = up.deck WHERE deck.parent_id IS NOT NULL)
       SELECT note.guid || '/' || card.ord AS key, deck.uid FROM up JOIN card ON card.id = up.card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = up.deck`,
    );
    for (const { key, uid } of rows) under.set(key, (under.get(key) ?? new Set()).add(uid));
    for (const { uid } of await d.store.all<{ uid: string }>("SELECT uid FROM deck WHERE deleted_at IS NOT NULL")) deletedDecks.add(uid);
  };

  const keys = async (d: Device, where = "true") =>
    (await d.store.all<{ key: string }>(`SELECT note.guid || '/' || card.ord AS key FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id WHERE ${where}`)).map((r) => r.key);
  const reviewTimes = async (d: Device) => new Set((await d.store.all<{ reviewed_at: number }>("SELECT reviewed_at FROM review")).map((r) => r.reviewed_at));
  const decksOf = async (d: Device) => flatDecks(await d.engine.listDecks());
  const cardsOf = async (d: Device): Promise<Card[]> => (await Promise.all((await d.engine.listDecks()).map((deck) => d.engine.listCards(deck.id)))).flat();

  const file = async () =>
    apkg({
      cards: [1, 2, 3].map((n) => ({ type: 0, queue: 0, due: n })),
      values: ["en", "one"],
    });

  const picture = (name: string) => ({ name, bytes: Uint8Array.from([137, 80, 78, 71, name.length, int(3)]) });

  const actions: [weight: number, name: string, act: (d: Device, i: number) => Promise<unknown>][] = [
    [8, "add", async (d) => {
      const deck = one(await decksOf(d)) ?? (await d.engine.createDeck(one(["Norsk", "Tysk"])!));
      const withPicture = rnd() < 0.25;
      const name = `p${int(3)}.png`;
      const front = `w${int(1000)}${withPicture ? ` <img src="${name}">` : ""}`;
      await d.engine.addCard(deck.id, { front, back: "b" }, { reversed: rnd() < 0.2, pictures: withPicture ? [picture(name)] : [] });
    }],
    [3, "deck", async (d) => d.engine.createDeck(one(["Norsk", "Tysk", "Verb"])!, rnd() < 0.5 ? one(await decksOf(d))?.id : undefined)],
    [3, "rename", async (d) => {
      const deck = one(await decksOf(d));
      if (deck) await d.engine.renameDeck(deck.id, one(["Norsk", "Tysk", "Verb", "Ord"])!);
    }],
    [3, "nest", async (d) => {
      const decks = await decksOf(d);
      const deck = one(decks);
      if (deck) await d.engine.moveDeck(deck.id, rnd() < 0.3 ? null : one(decks)!.id);
    }],
    [2, "delete deck", async (d, i) => {
      const deck = one(await decksOf(d));
      if (!deck || rnd() < 0.3) return;
      for (const key of await keys(d, `deck.id IN (WITH RECURSIVE t(id) AS (SELECT ${deck.id} UNION SELECT c.id FROM deck c JOIN t ON c.parent_id = t.id) SELECT id FROM t)`)) mayGo.add(key);
      await d.engine.deleteDeck(deck.id);
      undos[i]!.push(() => d.engine.undeleteDeck(deck.id));
    }],
    [4, "delete", async (d, i) => {
      const cards = some(await cardsOf(d));
      if (cards.length === 0) return;
      for (const key of await keys(d, `card.id IN (${cards.map((c) => c.id).join(",")})`)) mayGo.add(key);
      const gone = await d.engine.deleteCards(cards.map((c) => c.id));
      undos[i]!.push(() => gone.undo());
    }],
    [6, "undo", async (_, i) => {
      const undo = undos[i]!.pop();
      if (undo) await undo();
    }],
    [5, "edit", async (d) => {
      const card = one(await cardsOf(d));
      if (!card) return;
      const withPicture = rnd() < 0.15;
      const name = `p${int(3)}.png`;
      await d.engine.editCard(card.id, { back: `e${int(1000)}${withPicture ? ` <img src="${name}">` : ""}` }, withPicture ? [picture(name)] : []);
    }],
    [4, "move", async (d, i) => {
      const deck = one(await decksOf(d));
      const cards = some(await cardsOf(d));
      if (!deck || cards.length === 0) return;
      const moved = await d.engine.moveCards(cards.map((c) => c.id), deck.id);
      undos[i]!.push(() => moved.undo());
    }],
    [3, "tag", async (d, i) => {
      const cards = some(await cardsOf(d));
      const changed = await d.engine.changeTags(cards.map((c) => c.id), rnd() < 0.7 ? { add: [one(["a", "b", "c"])!] } : { remove: ["a"] });
      undos[i]!.push(() => changed.undo());
    }],
    [2, "star", async (d) => d.engine.setStarred(some(await cardsOf(d)).map((c) => c.id), rnd() < 0.7)],
    [2, "pause", async (d) => d.engine.setPaused(some(await cardsOf(d)).map((c) => c.id), rnd() < 0.7)],
    [18, "rate", async (d, i) => {
      let held = runs[i];
      if (!held || !held.run.current() || rnd() < 0.2) {
        const deck = one(await decksOf(d));
        if (!deck) return;
        const run = rnd() < 0.5 ? await d.engine.startRun(deck.id) : await d.engine.studyThese(deck.id, "", {});
        held = runs[i] = { run, times: [] };
      }
      const card = held.run.current();
      if (!card) return;
      const [key] = await keys(d, `card.id = ${card.id}`);
      const before = await reviewTimes(d);
      await held.run.rate(one(["again", "hard", "good", "easy"] as const)!);
      for (const at of await reviewTimes(d)) {
        if (before.has(at)) continue;
        held.times.push(at);
        given.set(at, key!);
      }
    }],
    [4, "undo rating", async (d, i) => {
      const held = runs[i];
      if (!held?.run.canUndo()) return;
      const before = await reviewTimes(d);
      await held.run.undo();
      const after = await reviewTimes(d);
      for (const at of before) if (!after.has(at)) takenBack.add(at);
    }],
    [3, "start again", async (d, i) => {
      const done = await d.engine.startAgain(some(await cardsOf(d)).map((c) => c.id));
      undos[i]!.push(() => done.undo());
    }],
    [2, "import", async (d) => {
      // A deck with these notes that is deleted here moves them to new guids.
      for (const key of await keys(d, "deck.deleted_at IS NOT NULL")) mayGo.add(key);
      await d.engine.importApkg(await file(), { ifHere: rnd() < 0.8 ? "update" : "keepBoth" });
    }],
    [2, "settings", async (d) => d.engine.setSettings(rnd() < 0.5 ? { newPerDay: int(30) } : rnd() < 0.5 ? { aim: one([80, 85, 90, 95] as const)! } : { dayStartsAt: int(6) })],
    [3, "restart", async (d, i) => {
      await d.restart();
      undos[i]!.length = 0;
      runs[i] = null;
    }],
    [20, "sync", async (d) => {
      const fails = rnd() < 0.3;
      const after = rnd() < 0.5 ? "before" : "after";
      try {
        await d.sync(server, { fail: () => (fails && rnd() < 0.2 ? after : null), sendOnly: rnd() < 0.15, pageSize: rnd() < 0.3 ? 3 : undefined });
      } catch (e) {
        if ((e as Error).name !== "Offline") throw e;
      }
    }],
  ];
  const total = actions.reduce((sum, [w]) => sum + w, 0);

  for (const d of devices) await d.signIn(server);
  const log: string[] = [];
  for (let step = 0; step < STEPS; step++) {
    const i = int(devices.length);
    const d = devices[i]!;
    let roll = rnd() * total;
    const [, name, act] = actions.find(([w]) => (roll -= w) < 0)!;
    time += 1000 + int(rnd() < 0.05 ? 2 * DAY : 20 * 60_000);
    await d.tick(time);
    log.push(`${step} ${i} ${name}`);
    (globalThis as any).step = `${step}/${i}/${name}`;
    if (process.env.DBG) {
      const rows = await d.store.all("SELECT s.kind, substr(s.key, 33) k, s.local_id, s.base, s.dirty, s.deleted FROM sync_row s WHERE s.guid = ?", [process.env.DBG]);
      console.log("STATE", step, i, name, JSON.stringify(rows.map(Object.values)), JSON.stringify((await d.store.all("SELECT card.id, ord, deck_id FROM card JOIN note ON note.id = card.note_id WHERE guid = ?", [process.env.DBG])).map(Object.values)), JSON.stringify((await d.store.all("SELECT id FROM note WHERE guid = ?", [process.env.DBG])).map(Object.values)));
    }
    try {
      await act(d, i);
    } catch (e) {
      if (name === "sync" || !EXPECTED.test((e as Error).message)) throw new Error(`step ${step} device ${i} ${name}: ${(e as Error).stack}`);
    }
    await watch(d);
    const wrong = await broken(d.store);
    if (wrong.length > 0) throw new Error(`step ${step} device ${i} ${name}: ${wrong.join("; ")}`);
  }

  for (let round = 0; round < 4; round++) {
    for (const d of devices) {
      time += 1000;
      await d.tick(time);
      await d.sync(server);
      expect(await broken(d.store)).toEqual([]);
    }
  }
  const want = serverRows(server);
  for (const [i, d] of devices.entries()) {
    expect(await rowsOf(d.store), `device ${i}`).toEqual(want);
    expect(await d.engine.unsent(), `device ${i} unsent`).toBe(0);
  }
  const sent = server.received;
  for (const d of devices) await d.sync(server);
  expect(server.received, "a second sync sends nothing").toBe(sent);

  const there = await reviewTimes(devices[0]!);
  const inDeletedDeck = (key: string) => [...(under.get(key) ?? [])].some((uid) => deletedDecks.has(uid));
  const lost = [...given].filter(([at, key]) => !takenBack.has(at) && !mayGo.has(key) && !inDeletedDeck(key) && !there.has(at));
  expect(lost, "answers lost").toEqual([]);

  // A file that a note names, and that the server has, is the same on every device.
  for (const [i, d] of devices.entries()) {
    for (const name of await namesInUse(d.store, "1", [])) {
      const hash = server.names.get(name);
      if (!hash || !server.files.has(hash)) continue;
      const [local] = await d.store.all<{ bytes: Uint8Array }>("SELECT bytes FROM media WHERE name = ?", [name]);
      expect(local && (await sha256Hex(local.bytes)), `device ${i} file ${name}`).toBe(hash);
    }
  }
  return { rows: want.length, answers: there.size, lostOk: given.size };
}

describe("three devices, random actions", () => {
  const seeds = ONE ? [Number(ONE)] : Array.from({ length: SEEDS }, (_, i) => FROM + i);
  it(`ends with the same rows everywhere (${seeds.length} seeds)`, { timeout: 30 * 60_000 }, async () => {
    const failed: string[] = [];
    for (const seed of seeds) {
      try {
        await session(seed);
      } catch (e) {
        failed.push(`seed ${seed}: ${(e as Error).message.slice(0, 1500)}`);
        if (failed.length >= 5) break;
      }
    }
    expect(failed).toEqual([]);
  });
});
