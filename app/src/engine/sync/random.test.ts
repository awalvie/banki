/*
 * Three devices do real engine actions and sync at random, with clocks that differ and requests that fail. At the
 * end all must hold the same rows as the server, and no answer may be lost. The second test starts with decks on
 * devices before sync is on, restores backups, and loses data on the server. `SYNC_SEEDS=200` runs more seeds,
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

type Mode = {
  /** The devices have decks, from one Anki file and from each other's backups, before sync goes on. */
  prior?: boolean;
  /** Backups are made, and restored on any device. */
  restore?: boolean;
  /** The server gets a new, empty data folder, or an older copy of its data. */
  loss?: boolean;
};

/**
 * A reason that an answer can be gone: something removed its card. By ADR 0018 the newest change wins, so it
 * explains only an answer that is not newer than the removal, by the clocks of the devices.
 */
type Removal = {
  /** The keys of the cards that went. */
  cards: Set<string>;
  /** The guids of the notes that went: with its last card here a note goes, and older cards of it elsewhere. */
  notes: Set<string>;
  /** The uids of the decks that were deleted: what any device had in them, or below them, by then goes too. */
  decks: Set<string>;
  at: number;
  /** The answers that the device held then. Its Undo brings them back, so they must not be lost. */
  held: Set<number>;
  undone: boolean;
};

async function session(seed: number, mode: Mode = {}) {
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

  /** Each answer given (also a start again), by its time, with the key of its card. */
  const given = new Map<number, string>();
  const guidOf = (key: string) => key.slice(0, key.lastIndexOf("/"));
  /** The notes that have no card left when these cards go. */
  const lastOf = async (d: Device, cards: Set<string>) => {
    const left = new Set((await keys(d)).filter((k) => !cards.has(k)).map(guidOf));
    return new Set([...cards].map(guidOf).filter((g) => !left.has(g)));
  };
  /** Answers that a person took back: Undo of a rating, or of a start again. They must go, so none counts as lost. */
  const takenBack = new Set<number>();
  const removals: Removal[] = [];
  /**
   * Answers that only one device had, and that it removed while its sync was off: nothing can know of them.
   * An Undo on that device takes them out again.
   */
  const gone = new Set<number>();
  /** Deletes of decks on a device with sync off: sync sends them, if the deck still waits for its Undo time then. */
  const laterRemovals = devices.map(() => [] as { uid: string; removal: Removal }[]);
  const signedIn = devices.map(() => false);
  /** Backup files, from any device. */
  const backups: Uint8Array[] = [];
  const copies: ReturnType<Server["copyData"]>[] = [];

  const keys = async (d: Device, where = "true") =>
    (await d.store.all<{ key: string }>(`SELECT note.guid || '/' || card.ord AS key FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id WHERE ${where}`)).map((r) => r.key);
  const reviewTimes = async (d: Device) => new Set((await d.store.all<{ reviewed_at: number }>("SELECT reviewed_at FROM review")).map((r) => r.reviewed_at));
  const decksOf = async (d: Device) => flatDecks(await d.engine.listDecks());
  const cardsOf = async (d: Device): Promise<Card[]> => (await Promise.all((await d.engine.listDecks()).map((deck) => d.engine.listCards(deck.id)))).flat();

  const deckUids = async (d: Device) => new Set((await d.store.all<{ uid: string }>("SELECT uid FROM deck")).map((r) => r.uid));
  /**
   * Where each card and each deck was seen: in or under which deck, and the first time it was, by the clock of the
   * device that had it so.
   */
  const inDeck = new Map<string, [key: string, uid: string, at: number]>();
  const underDeck = new Map<string, [child: string, parent: string, at: number]>();
  const seen = (map: Map<string, [string, string, number]>, a: string, b: string, at: number) => {
    const had = map.get(`${a} ${b}`);
    if (!had || at < had[2]) map.set(`${a} ${b}`, [a, b, at]);
  };
  const watch = async (d: Device) => {
    const at = d.clock.now();
    for (const r of await d.store.all<{ key: string; uid: string }>("SELECT note.guid || '/' || card.ord AS key, deck.uid FROM card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id"))
      seen(inDeck, r.key, r.uid, at);
    for (const r of await d.store.all<{ child: string; parent: string }>("SELECT deck.uid AS child, p.uid AS parent FROM deck JOIN deck p ON p.id = deck.parent_id"))
      seen(underDeck, r.child, r.parent, at);
  };
  /** Uids that a deck had before the first sync gave it the server's uid, for a deck with the same full name. */
  const before = new Map<string, Set<string>>();
  const synced = async (d: Device, options?: Parameters<Device["sync"]>[1]) => {
    const list = async () => new Map((await d.store.all<{ id: number; uid: string }>("SELECT id, uid FROM deck")).map((r) => [r.id, r.uid]));
    const was = await list();
    try {
      await d.sync(server, options);
    } finally {
      for (const [id, uid] of await list()) {
        const old = was.get(id);
        if (old && old !== uid) before.set(uid, (before.get(uid) ?? new Set()).add(old));
      }
    }
  };
  /** Whether a removal explains that answers on this card are gone. */
  const removes = (removal: Removal, key: string) => {
    if (removal.cards.has(key) || removal.notes.has(guidOf(key))) return true;
    const decks = new Set(removal.decks);
    for (let more = true; more; ) {
      more = false;
      for (const uid of decks) {
        for (const old of before.get(uid) ?? []) {
          if (decks.has(old)) continue;
          decks.add(old);
          more = true;
        }
      }
      for (const [child, parent, at] of underDeck.values()) {
        if (at <= removal.at && decks.has(parent) && !decks.has(child)) {
          decks.add(child);
          more = true;
        }
      }
    }
    return [...inDeck.values()].some(([card, uid, at]) => card === key && at <= removal.at && decks.has(uid));
  };
  /** The answers on these cards, or with these times, that no other device and not the server has. */
  const onlyOn = async (i: number, times: number[]) => {
    const elsewhere = new Set<number>();
    for (const [j, other] of devices.entries()) if (j !== i) (await reviewTimes(other)).forEach((t) => elsewhere.add(t));
    for (const row of server.rows.values()) if (row.kind === "review" && !row.deleted) elsewhere.add(Number(row.key.split("/").at(-2)));
    return times.filter((t) => !elsewhere.has(t));
  };
  const answersOn = async (d: Device, cards: Set<string>) =>
    (await d.store.all<{ at: number; key: string }>("SELECT review.reviewed_at AS at, note.guid || '/' || card.ord AS key FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id"))
      .filter((r) => cards.has(r.key))
      .map((r) => r.at);

  /**
   * The time a delete gets on this device: its clock, but never before the last change of what it deletes. So a
   * device with a slow clock can delete a card from a fast one, and then an answer given later, by the clocks,
   * before that stamp goes too.
   */
  const stampOf = async (d: Device, cards: Set<string>) => {
    // A deleted deck can also be what dates the delete.
    const rows = await d.store.all<{ key: string; changed: number }>("SELECT key, changed FROM sync_row WHERE kind IN ('card', 'schedule', 'review') AND NOT deleted");
    const times = rows.filter((r) => cards.has(r.key.split("/").slice(0, 2).join("/"))).map((r) => r.changed);
    // The triggers read the clock a little later than this.
    return Math.max(d.clock.now(), ...times) + 1000;
  };
  /**
   * Call before device `i` removes cards or decks. Gives what to call after an Undo of it, and records why the
   * answers on them can be gone.
   */
  const removing = async (i: number, cards: string[], decks = new Set<string>()) => {
    const d = devices[i]!;
    for (const other of devices) await watch(other);
    const at = d.clock.now() + 1000;
    const removal: Removal = { cards: new Set(cards), notes: await lastOf(d, new Set(cards)), decks, at, held: new Set(), undone: false };
    const here = (await keys(d)).filter((key) => removes(removal, key));
    removal.at = await stampOf(d, new Set(here));
    const held = await answersOn(d, new Set(here));
    removal.held = new Set(held);
    if (signedIn[i]) {
      removals.push(removal);
      return () => void (removal.undone = true);
    }
    const mine = await onlyOn(i, held);
    mine.forEach((t) => gone.add(t));
    for (const uid of decks) laterRemovals[i]!.push({ uid, removal });
    return () => {
      removal.undone = true;
      mine.forEach((t) => gone.delete(t));
    };
  };

  const signIn = async (i: number) => {
    const d = devices[i]!;
    if (signedIn[i]) return;
    for (const { uid, removal } of laterRemovals[i]!) {
      const [waits] = await d.store.all("SELECT 1 FROM deck WHERE uid = ? AND deleted_at IS NOT NULL", [uid]);
      if (waits) removals.push(removal);
    }
    await d.signIn(server);
    signedIn[i] = true;
  };

  /**
   * A restore removes what the backup does not have. With sync on, that goes to the other devices: the answers that
   * this device had go, and so do older answers on the cards and decks that went. With sync off, only answers
   * that no other device has are gone.
   */
  const restore = async (i: number, bytes: Uint8Array) => {
    const d = devices[i]!;
    const [cardsBefore, decksBefore, timesBefore] = [new Set(await keys(d)), await deckUids(d), await reviewTimes(d)];
    const at = await stampOf(d, cardsBefore);
    const notesBefore = new Set([...cardsBefore].map(guidOf));
    await d.engine.restore(bytes);
    const [cardsAfter, decksAfter, timesAfter] = [new Set(await keys(d)), await deckUids(d), await reviewTimes(d)];
    const cards = new Set([...cardsBefore].filter((c) => !cardsAfter.has(c)));
    const decks = new Set([...decksBefore].filter((u) => !decksAfter.has(u)));
    const dropped = [...timesBefore].filter((t) => !timesAfter.has(t));
    if (signedIn[i]) {
      dropped.forEach((t) => gone.add(t));
      const notesAfter = new Set([...cardsAfter].map(guidOf));
      removals.push({ cards, notes: new Set([...notesBefore].filter((g) => !notesAfter.has(g))), decks, at, held: new Set(), undone: false });
    } else (await onlyOn(i, dropped)).forEach((t) => gone.add(t));
    undos[i]!.length = 0;
    runs[i] = null;
    laterRemovals[i]!.length = 0;
  };

  const file = async () =>
    apkg({
      cards: [1, 2, 3].map((n) => ({ type: 0, queue: 0, due: n })),
      values: ["en", "one"],
    });

  const picture = (name: string) => ({ name, bytes: Uint8Array.from([137, 80, 78, 71, name.length, int(3)]) });

  /** Each device looks at the server, and nothing more: what a lower `seq` needs before anybody writes again. */
  const everyoneLooks = async () => {
    for (const [i, d] of devices.entries()) {
      if (!signedIn[i]) continue;
      let calls = 0;
      await synced(d, { fail: () => (calls++ === 0 ? null : "before") }).catch((e: Error) => {
        if (e.name !== "Offline") throw e;
      });
    }
  };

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
      const [{ uid }] = await d.store.all<{ uid: string }>("SELECT uid FROM deck WHERE id = ?", [deck.id]);
      const undone = await removing(i, [], new Set([uid]));
      await d.engine.deleteDeck(deck.id);
      // No screen goes on with a review of a deck that it just deleted.
      runs[i] = null;
      undos[i]!.push(async () => {
        await d.engine.undeleteDeck(deck.id);
        undone();
      });
    }],
    [4, "delete", async (d, i) => {
      const cards = some(await cardsOf(d));
      if (cards.length === 0) return;
      const undone = await removing(i, await keys(d, `card.id IN (${cards.map((c) => c.id).join(",")})`));
      const deleted = await d.engine.deleteCards(cards.map((c) => c.id));
      undos[i]!.push(async () => {
        await deleted.undo();
        undone();
      });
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
      const said = one(["again", "hard", "good", "easy", "known"] as const)!;
      await (said === "known" ? held.run.know() : held.run.rate(said));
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
      const before = await reviewTimes(d);
      const done = await d.engine.startAgain(some(await cardsOf(d)).map((c) => c.id));
      const resets = (await d.store.all<{ at: number; key: string }>("SELECT reviewed_at AS at, note.guid || '/' || card.ord AS key FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id WHERE review.kind = 'reset'"))
        .filter((r) => !before.has(r.at));
      resets.forEach((r) => given.set(r.at, r.key));
      undos[i]!.push(async () => {
        await done.undo();
        resets.forEach((r) => takenBack.add(r.at));
      });
    }],
    [2, "import", async (d, i) => {
      // An import gives new guids to notes in a deck that is deleted here: a delete of the old keys.
      const setAside = await keys(d, "deck.deleted_at IS NOT NULL");
      if (setAside.length > 0) await removing(i, setAside);
      await d.engine.importApkg(await file(), { ifHere: rnd() < 0.8 ? "update" : "keepBoth" });
    }],
    [2, "settings", async (d) => d.engine.setSettings(rnd() < 0.5 ? { newPerDay: int(30) } : rnd() < 0.5 ? { aim: one([80, 85, 90, 95] as const)! } : { dayStartsAt: int(6) })],
    [3, "restart", async (d, i) => {
      await d.restart();
      undos[i]!.length = 0;
      runs[i] = null;
    }],
    [mode.restore ? 4 : 0, "backup", async (d) => void backups.push(await d.engine.backup())],
    [mode.restore ? 4 : 0, "restore", async (_, i) => {
      const bytes = one(backups);
      if (bytes) await restore(i, bytes);
    }],
    [mode.loss ? 1 : 0, "new server", async () => server.wipe()],
    [mode.loss ? 2 : 0, "copy server", async () => void copies.push(server.copyData())],
    [mode.loss ? 2 : 0, "old server", async () => {
      const copied = one(copies);
      if (!copied || copied.seq > server.seq) return;
      server.putBack(copied);
      await everyoneLooks();
    }],
    [20, "sync", async (d, i) => {
      // With decks from before: sync goes on at some moment, and each device has its own time alone first.
      if (!signedIn[i]) {
        if (rnd() < 0.75) return;
        await signIn(i);
      }
      const fails = rnd() < 0.3;
      const after = rnd() < 0.5 ? "before" : "after";
      const sendOnly = rnd() < 0.15;
      // Rows come in only when no review runs (ADR 0018): a run ends before a full sync.
      if (!sendOnly) runs[i] = null;
      try {
        await synced(d, { fail: () => (fails && rnd() < 0.2 ? after : null), sendOnly, pageSize: rnd() < 0.3 ? 3 : undefined });
      } catch (e) {
        if ((e as Error).name !== "Offline") throw e;
      }
    }],
  ];
  const total = actions.reduce((sum, [w]) => sum + w, 0);

  if (mode.prior) {
    const bytes = await file();
    await devices[0]!.engine.importApkg(bytes.slice());
    await devices[1]!.engine.importApkg(bytes.slice());
    if (rnd() < 0.5) await devices[2]!.engine.importApkg(bytes.slice());
    else await restore(2, await devices[int(2)]!.engine.backup());
  } else for (const i of devices.keys()) await signIn(i);
  const log: string[] = [];
  for (let step = 0; step < STEPS; step++) {
    const i = int(devices.length);
    const d = devices[i]!;
    let roll = rnd() * total;
    const [, name, act] = actions.find(([w]) => (roll -= w) < 0)!;
    time += 1000 + int(rnd() < 0.05 ? 2 * DAY : 20 * 60_000);
    await d.tick(time);
    log.push(`${step} ${i} ${name}`);
    try {
      await act(d, i);
    } catch (e) {
      if (name === "sync" || !EXPECTED.test((e as Error).message)) throw new Error(`step ${step} device ${i} ${name}: ${(e as Error).stack}`);
    }
    await watch(d);
    const wrong = await broken(d.store);
    if (wrong.length > 0) throw new Error(`step ${step} device ${i} ${name}: ${wrong.join("; ")}`);
  }

  for (const i of devices.keys()) await signIn(i);
  for (let round = 0; round < 4; round++) {
    for (const d of devices) {
      time += 1000;
      await d.tick(time);
      await synced(d);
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
  const explained = (at: number, key: string) =>
    // A restore with sync on, or a removal with sync off, of the only copy.
    gone.has(at) ||
    removals.some((r) =>
      r.held.has(at)
        ? // The device removed an answer that it had: that stands whatever the clocks say, until its Undo.
          !r.undone
        : // An answer that the removing device never had goes with the card only when it is not newer.
          at <= r.at && removes(r, key),
    );
  const lost = [...given].filter(([at, key]) => !takenBack.has(at) && !there.has(at) && !explained(at, key));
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
  return { given: given.size, kept: there.size };
}

describe("three devices, random actions", () => {
  const seeds = ONE ? [Number(ONE)] : Array.from({ length: SEEDS }, (_, i) => FROM + i);
  const run = async (mode: (seed: number) => Mode) => {
    const failed: string[] = [];
    for (const seed of seeds) {
      try {
        await session(seed, mode(seed));
      } catch (e) {
        failed.push(`seed ${seed}: ${(e as Error).message.slice(0, 1500)}`);
        if (failed.length >= 5) break;
      }
    }
    expect(failed).toEqual([]);
  };

  it(`ends with the same rows everywhere (${seeds.length} seeds)`, { timeout: 30 * 60_000 }, () => run(() => ({})));

  // Most seeds start with decks from before sync: the most likely real start.
  it(`with decks from before, restores and a server that lost data (${seeds.length} seeds)`, { timeout: 30 * 60_000 }, () =>
    run((seed) => ({ prior: seed % 4 !== 0, restore: seed % 3 !== 0, loss: seed % 2 === 0 })),
  );
});
