import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crc32, deflateSync } from "node:zlib";
import { memoryStore, testBackup, testExporter, testImporter } from "../test/memory-store";
import { createEngine } from "./engine";

/**
 * The web side of `just android-test`: files move between the phone app and this engine. It runs only when that
 * recipe gives it a folder in PHONE_DIR.
 */
const dir = process.env.PHONE_DIR;
const step = process.env.PHONE_STEP;
const clock = { now: () => Date.now() };

/** A PNG of noise, which does not compress: a picture of some megabytes. */
function bigPng(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let i = 0, seed = 1; i < rows.length; i++) {
    seed = (seed * 48271) % 2147483647;
    if (i % (width * 3 + 1) !== 0) rows[i] = seed & 0xff;
  }
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A WAV of a quiet tone: a minute is some megabytes. */
function bigWav(seconds: number) {
  const rate = 44_100;
  const out = Buffer.alloc(44 + seconds * rate * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(out.length - 8, 4);
  out.write("WAVEfmt ", 8);
  [16, 1 | (1 << 16), rate, rate * 2, 2 | (16 << 16)].forEach((n, i) => out.writeUInt32LE(n, 16 + 4 * i));
  out.write("data", 36);
  out.writeUInt32LE(out.length - 44, 40);
  for (let i = 0; i < seconds * rate; i++) out.writeInt16LE(Math.round(600 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + 2 * i);
  return out;
}

const setup = async () => {
  const store = await memoryStore();
  return { store, engine: await createEngine({ store, clock, importer: testImporter(store, clock), backup: testBackup(store), exporter: testExporter(store) }) };
};

describe.skipIf(!dir)("files between the phone and the web", () => {
  it.skipIf(step !== "fixtures")("makes a deck big enough to watch and to cancel", async () => {
    const { engine } = await setup();
    const deck = await engine.createDeck("Big deck");
    for (let i = 0; i < 20_000; i++) await engine.addCard(deck.id, { front: `front ${i}`, back: `back ${i}` });
    writeFileSync(`${dir}/big.apkg`, await engine.exportApkg(deck.id));
    // A deck to search with "å" and "Å".
    const other = await setup();
    const verbs = await other.engine.createDeck("Verb");
    for (const front of ["å glede seg til", "Å glede seg til"]) await other.engine.addCard(verbs.id, { front, back: "to look forward to" });
    await other.engine.addCard(verbs.id, { front: "huske", back: "to remember" });
    writeFileSync(`${dir}/search.apkg`, await other.engine.exportApkg(verbs.id));
    // A picture for the photo library: too wide and too heavy to store as it is.
    writeFileSync(`${dir}/big-photo.png`, bigPng(2400, 1200));
  }, 300_000);

  it.skipIf(step !== "fixtures")("makes a card with a big picture and a long sound", async () => {
    const { store, engine } = await setup();
    const deck = await engine.createDeck("Big files");
    await engine.addCard(deck.id, { front: 'huske<br><img src="big.png">[sound:big.wav]', back: "to remember" });
    for (const [name, bytes] of [["big.png", bigPng(1600, 1400)], ["big.wav", bigWav(60)]] as const) await store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", [name, bytes]);
    writeFileSync(`${dir}/big-media.apkg`, await engine.exportApkg(deck.id));
  }, 120_000);

  it.skipIf(step !== "video")("makes a card with a long sound and a video", async () => {
    const { store, engine } = await setup();
    const deck = await engine.createDeck("Sound and video");
    await engine.addCard(deck.id, { front: "huske [sound:long.wav][sound:clip.mp4]", back: "to remember" });
    // The video is a recording of the phone's own screen.
    for (const [name, bytes] of [["long.wav", bigWav(60)], ["clip.mp4", readFileSync(`${dir}/clip.mp4`)]] as const) await store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", [name, bytes]);
    writeFileSync(`${dir}/sound-video.apkg`, await engine.exportApkg(deck.id));
  }, 120_000);

  it.skipIf(step !== "check")("restores the phone's backup, reads its export, and makes a backup for the phone", async () => {
    const { store, engine } = await setup();
    await engine.restore(new Uint8Array(readFileSync(`${dir}/phone.banki`)));
    const decks = await engine.listDecks();
    expect(decks.map((d) => d.name)).toContain("Norsk ord");
    const [{ n }] = await store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review");
    expect(n).toBeGreaterThan(0);

    const other = await setup();
    const result = await other.engine.importApkg(new Uint8Array(readFileSync(`${dir}/phone.apkg`)));
    expect(result.hasScheduling).toBe(true);

    await engine.createDeck("From the web");
    writeFileSync(`${dir}/web.banki`, await engine.backup());
  });
});
