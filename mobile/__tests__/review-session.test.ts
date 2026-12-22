import { readFileSync } from "node:fs";
import { createEngine, makeBackup, makeImporter, type Card, type Engine, type Run } from "../../app/src/engine";
import { makeExporter } from "../../app/src/engine/export/export-apkg";
import { OutOfRoom } from "../../app/src/engine/store";
import { dataUrl, fromDataUrl } from "../src/data-url";
import { makeOpenFile } from "../src/expo-store";
import { GUARD_MS, reviewSession } from "../src/review-session";
import { nodeDriver } from "../test/node-expo-db";

// The rules of a review on the phone, on the real engine.
const openFile = makeOpenFile(nodeDriver);
const fixture = (name: string) => new Uint8Array(readFileSync(`${__dirname}/../../app/tests/fixtures/apkg/${name}`));

async function open(name = "basic-new.apkg") {
  let now = Date.parse("2026-12-02T12:00:00Z");
  const clock = { now: () => now };
  const store = await openFile();
  const parts = { store, openFile };
  const engine: Engine = await createEngine({ store, clock, importer: makeImporter({ ...parts, clock }), backup: makeBackup(parts), exporter: makeExporter({ ...parts, clock }) });
  await engine.importApkg(fixture(name));
  const [deck] = await engine.listDecks();
  const run = await engine.startRun(deck!.id);
  const toasts: { text: string; action?: { label: string; onPress: () => void } }[] = [];
  let fail: Error | null = null;
  let failRead: Error | null = null;
  const session = reviewSession(run, {
    write: async (work) => {
      if (fail) throw fail;
      const done = await work();
      if (failRead) throw failRead;
      return done;
    },
    toast: (text, action) => toasts.push({ text, action }),
    now: clock.now,
  });
  const reviews = async () => (await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review"))[0]!.n;
  return {
    engine,
    session,
    toasts,
    reviews,
    wait: (ms = GUARD_MS) => void (now += ms),
    failWrites: (e: Error | null) => void (fail = e),
    /** The write is saved, but the deck list cannot be read again. */
    failReads: (e: Error | null) => void (failRead = e),
  };
}

// The rows of the fixture's own review log.
let before = 0;
const start = async (name?: string) => {
  const it = await open(name);
  before = await it.reviews();
  return it;
};
const settle = () => new Promise((done) => setTimeout(done, 50));

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

it("rates one card for two fast taps", async () => {
  const { session, reviews, wait } = await start();
  const { card } = session.state();
  session.show();
  wait();
  await Promise.all([session.rate("good"), session.rate("good")]);
  // A second tap that comes after the save, at the same place: on the next card it is Show answer.
  wait(GUARD_MS - 1);
  session.show();
  await session.rate("good");
  expect(await reviews()).toBe(before + 1);
  expect(session.state().card!.id).not.toBe(card!.id);
  expect(session.state().flipped).toBe(false);
});

it("does not rate for two fast taps on Show answer", async () => {
  const { session, reviews, wait } = await start();
  session.show();
  wait(GUARD_MS - 1);
  await session.rate("good");
  expect(await reviews()).toBe(before);
  expect(session.state().flipped).toBe(true);
  wait();
  await session.rate("good");
  expect(await reviews()).toBe(before + 1);
});

it("never rates a card before its answer shows", async () => {
  const { session, reviews } = await start();
  await session.rate("good");
  expect(await reviews()).toBe(before);
});

it("keeps the card after a failed save, and Try again saves it", async () => {
  const { session, reviews, toasts, wait, failWrites } = await start();
  const { card } = session.state();
  session.show();
  wait();
  failWrites(new Error("broken"));
  await session.rate("good");
  expect(toasts.at(-1)!.text).toBe("banki couldn't save that rating.");
  expect(toasts.at(-1)!.action!.label).toBe("Try again");
  expect(session.state()).toMatchObject({ flipped: true, card: { id: card!.id } });
  expect(await reviews()).toBe(before);

  failWrites(null);
  toasts.at(-1)!.action!.onPress();
  await settle();
  expect(await reviews()).toBe(before + 1);
  expect(session.state().card!.id).not.toBe(card!.id);

  // The old toast's button does nothing for a card that is gone from the screen.
  toasts.at(-1)!.action!.onPress();
  await settle();
  expect(await reviews()).toBe(before + 1);
});

it("shows the next card without its answer when only the deck list fails to load", async () => {
  const { session, reviews, wait, failReads } = await start();
  const { card } = session.state();
  session.show();
  wait();
  failReads(new Error("no list"));
  await session.rate("good");
  expect(await reviews()).toBe(before + 1);
  expect(session.state().card!.id).not.toBe(card!.id);
  expect(session.state().flipped).toBe(false);
});

it("says why when the disk is full", async () => {
  const { session, toasts, wait, failWrites } = await start();
  session.show();
  wait();
  failWrites(new OutOfRoom());
  await session.rate("easy");
  expect(toasts.at(-1)!.text).toBe(new OutOfRoom().message);
});

it("takes back a rating and shows that card with its answer", async () => {
  const { session, reviews, toasts, wait } = await start();
  const { card } = session.state();
  session.show();
  wait();
  await session.rate("good");
  wait();
  await session.undo();
  expect(await reviews()).toBe(before);
  expect(session.state()).toMatchObject({ flipped: true, canUndo: false, card: { id: card!.id } });
  expect(toasts.at(-1)!.text).toMatch(/^Undid Good on /);
});

it("leaves a card banki cannot show out of the run", async () => {
  const { session } = await start("image-occlusion.apkg");
  expect(session.state()).toMatchObject({ left: 0, card: null });
});

// No run takes such a card. The screen still has Skip for one, as the web does.
it("skips a card banki cannot show, one for two fast taps, and never rates it", async () => {
  const cards = [1, 2].map((id) => ({ id, kind: "other", front: "Norge", back: "" }) as unknown as Card);
  const rate = jest.fn();
  const run = {
    current: () => cards[0] ?? null,
    cardsLeft: () => cards.length,
    summary: () => ({ cards: 0, answers: 0, ms: 0, skipped: 2 - cards.length }),
    canUndo: () => false,
    intervals: () => null,
    rate,
    skip: async () => void cards.shift(),
  } as unknown as Run;
  let now = 0;
  const session = reviewSession(run, { write: (work) => work(), toast: () => undefined, now: () => now });

  session.show();
  expect(session.state().flipped).toBe(false);
  await session.rate("good");
  await Promise.all([session.skip(), session.skip()]);
  now += GUARD_MS - 1;
  await session.skip();
  expect(session.state().left).toBe(1);
  now += 1;
  await session.skip();
  expect(session.state().card).toBeNull();
  expect(rate).not.toHaveBeenCalled();
});

it("drops a card that was paused while the app was away", async () => {
  const { engine, session, wait } = await start();
  const { card, left } = session.state();
  await engine.setPaused([card!.id], true);
  wait();
  await session.refresh();
  expect(session.state().left).toBe(left - 1);
  expect(session.state().card!.id).not.toBe(card!.id);
});

it("keeps the answer shown after an edit, with the new text", async () => {
  const { engine, session, wait } = await start();
  const { card, key } = session.state();
  session.show();
  wait();
  await engine.editCard(card!.id, { back: "new words" });
  await session.refresh();
  expect(session.state()).toMatchObject({ flipped: true, key, card: { id: card!.id, back: "new words" } });
});

it("shows the next card without its answer after a delete, and Undo brings the card back", async () => {
  const { engine, session, wait } = await start();
  const { card, left } = session.state();
  session.show();
  wait();
  const deleted = await engine.deleteCard(card!.id);
  await session.refresh();
  expect(session.state()).toMatchObject({ flipped: false, left: left - 1 });
  expect(session.state().card!.id).not.toBe(card!.id);
  wait();
  session.show();
  await deleted.undo();
  await session.putBack();
  expect(session.state()).toMatchObject({ flipped: false, left, card: { id: card!.id } });
});

it("is done when the last card is deleted, and Undo brings it back", async () => {
  const { engine, session } = await start();
  const current = session.state().card!;
  const others = (await engine.listCards(current.deckId, "", { limit: 100 })).filter((c) => c.id !== current.id);
  await engine.deleteCards(others.map((c) => c.id));
  await session.refresh();
  const { card } = session.state();
  const deleted = await engine.deleteCard(card!.id);
  await session.refresh();
  expect(session.state().card).toBeNull();
  await deleted.undo();
  await session.putBack();
  expect(session.state()).toMatchObject({ left: 1, card: { id: card!.id } });
});

it("gives the card face a file as one string, and back", () => {
  const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
  const url = dataUrl({ bytes, type: "audio/wav" });
  expect(url.startsWith("data:audio/wav;base64,")).toBe(true);
  expect(fromDataUrl(url)).toEqual({ bytes, type: "audio/wav" });
});
