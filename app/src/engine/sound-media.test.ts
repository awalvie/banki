import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { mediaRefs, renameMediaIn } from "./apkg/media";
import { sha1 } from "./crypto";
import { mediaType, soundMark } from "./media";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const bytes = new Uint8Array([1, 2, 3]);
const hex = async (b: Uint8Array) => Array.from(await sha1(b), (v) => v.toString(16).padStart(2, "0")).join("");

const setup = async () => {
  const app = await testApp(NOW);
  const deck = await app.engine.createDeck("Norsk ord");
  return { ...app, deck };
};

describe("a sound name with a sign", () => {
  // Anki decodes the entities of the name (rslib card_rendering/writer.rs L153-L155).
  it("is read with its entities decoded, and written with them", () => {
    expect(mediaRefs("[sound:a &amp; b.mp3]").sounds).toEqual(["a & b.mp3"]);
    expect(soundMark("a & b.mp3")).toBe("[sound:a &amp; b.mp3]");
    expect(renameMediaIn("[sound:a &amp; b.mp3]", new Map([["a & b.mp3", "a & b-1.mp3"]]))).toBe("[sound:a &amp; b-1.mp3]");
  });
});

describe("the type of a file", () => {
  it.each([["a.mp4", "video/mp4"], ["a.WEBM", "video/webm"], ["a.mov", "video/quicktime"], ["a.m4a", "audio/mp4"], ["a.3gp", "audio/3gpp"], ["a.ogg", "audio/ogg"]])("of %s is %s", (name, type) => {
    expect(mediaType(name)).toBe(type);
  });
});

describe("a sound added in banki", () => {
  it("keeps its file name, made safe as Anki does", async () => {
    const { engine } = await setup();
    expect(await engine.soundName("Hus: [nb]\u00a0?.MP3", bytes)).toBe("hus nb .mp3");
    expect(await engine.soundName("con.wav", bytes)).toBe("con_.wav");
    expect(await engine.soundName("a..%20b.ogg", bytes)).toBe("a.20b.ogg");
    const long = await engine.soundName(`${"å".repeat(100)}.m4a`, bytes);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(120);
    expect(long.endsWith(".m4a")).toBe(true);
  });

  it("gets its hash in the name when another file has that name", async () => {
    const { engine, store } = await setup();
    await store.run("INSERT INTO media (name, bytes) VALUES (?, ?)", ["hus.mp3", new Uint8Array([9])]);
    expect(await engine.soundName("hus.mp3", bytes)).toBe(`hus-${await hex(bytes)}.mp3`);
    // Also a file that waits in the editor, not saved yet.
    expect(await engine.soundName("bok.mp3", bytes, [{ name: "bok.mp3", bytes: new Uint8Array([9]) }])).toBe(`bok-${await hex(bytes)}.mp3`);
    expect(await engine.soundName("bok.mp3", bytes, [{ name: "bok.mp3", bytes }])).toBe("bok.mp3");
  });

  it("is stored byte for byte with the card that names it, and only then", async () => {
    const { engine, store, deck } = await setup();
    const file = { name: "hus.m4a", bytes };
    await engine.addCard(deck.id, { front: "a", back: "b" }, { pictures: [file] });
    expect(await store.all("SELECT name FROM media")).toEqual([]);
    await engine.addCard(deck.id, { front: soundMark("hus.m4a"), back: "a house" }, { pictures: [file] });
    expect((await engine.media(["hus.m4a"])).get("hus.m4a")).toEqual({ bytes, type: "audio/mp4" });
  });

  it("refuses a name that is no sound", async () => {
    const { engine, deck } = await setup();
    for (const name of ["a.html", "a.mp4"]) {
      await expect(engine.addCard(deck.id, { front: soundMark(name), back: "b" }, { pictures: [{ name, bytes }] })).rejects.toThrow();
    }
  });
});
