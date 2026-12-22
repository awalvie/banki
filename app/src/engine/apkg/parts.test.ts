import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { openMemoryStore } from "../../store/sqlite";
import { readLegacyCatalog, readModernCatalog } from "./catalog";
import { readReviews } from "./collection";
import { BrokenFile, TooLarge, TooOld } from "./errors";
import { Budget, inflateZstd } from "./limits";
import { mediaName, mediaNamesIn, mediaRefs, readLegacyMediaMap, safeMediaName, stripSounds } from "./media";
import { decodeMessage, repeatedBytes, varintField } from "./protobuf";

const wasm = readFileSync(createRequire(import.meta.url).resolve("wa-sqlite/dist/wa-sqlite.wasm"));
const emptyStore = () => openMemoryStore({ wasm });
const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);

describe("protobuf", () => {
  it("lets the last value of a repeated field win", () => {
    expect(varintField(decodeMessage(bytes(0x08, 1, 0x08, 7)), 1)).toBe(7);
  });

  it("keeps every value when asked for a repeated field", () => {
    const message = bytes(0x0a, 1, 65, 0x0a, 1, 66);
    expect(repeatedBytes(decodeMessage(message), 1).map((b) => b[0])).toEqual([65, 66]);
  });

  it("throws BrokenFile when a number past 2^53 is read, and only then", () => {
    const message = decodeMessage(bytes(0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f, 0x10, 3));
    expect(varintField(message, 2)).toBe(3);
    expect(() => varintField(message, 1)).toThrow(BrokenFile);
  });

  it("skips fixed-size fields", () => {
    expect(varintField(decodeMessage(bytes(0x0d, 1, 2, 3, 4, 0x11, 1, 2, 3, 4, 5, 6, 7, 8, 0x08, 9)), 1)).toBe(9);
  });

  it.each([
    ["a cut-off 32-bit field", bytes(0x0d, 1, 2)],
    ["a cut-off 64-bit field", bytes(0x11, 1, 2, 3)],
    ["a cut-off varint", bytes(0x08, 0x80)],
    ["a cut-off length-delimited field", bytes(0x0a, 5, 1)],
    ["a varint that never ends", bytes(0x08, ...Array(11).fill(0x80))],
    ["an unknown wire type", bytes(0x0b)],
  ])("throws BrokenFile for %s", (_name, message) => {
    expect(() => decodeMessage(message)).toThrow(BrokenFile);
  });
});

describe("media names", () => {
  it.each([
    ["cat.png", "cat.png"],
    ["../x.png", null],
    ["a/b.png", null],
    ["a\\b.png", null],
    ["a\0b.png", null],
    ["..", null],
    ["", null],
  ])("safeMediaName(%j)", (name, expected) => {
    expect(safeMediaName(name)).toBe(expected);
  });

  it("normalises a name to NFC", () => {
    expect(safeMediaName("e\u0301.png")).toBe("\u00e9.png");
  });

  it("finds images and sounds, decoding entities, URL escapes and NFC", () => {
    const field = `<img class="a" src="x&amp;y.png"> <IMG src='e\u0301.png'><img src=plain.png> [sound:s%20t.mp3]`;
    expect(mediaNamesIn(field)).toEqual(["x&y.png", "\u00e9.png", "plain.png", "s t.mp3"]);
  });

  it("reads every name one way: trimmed, decoded, NFC", () => {
    expect(mediaName(" caf\u00e9%20bar.png ")).toBe("caf\u00e9 bar.png");
    expect(mediaName("cafe\u0301.png")).toBe("caf\u00e9.png");
    expect(mediaName("100%.png")).toBe("100%.png");
    expect(mediaRefs('<img src=" a%20b.png "> [sound: e\u0301.mp3 ]')).toEqual({ images: ["a b.png"], sounds: ["\u00e9.mp3"] });
  });

  it("takes sound marks out of text", () => {
    expect(stripSounds("a [sound:x.mp3]b[sound:y.mp3] [sound:open")).toBe("a b [sound:open");
  });

  it("skips remote and inline sources", () => {
    expect(mediaNamesIn(`<img src="https://a.example/x.png"><img src="data:image/png;base64,AA"><img src="//a/x.png">`)).toEqual([]);
  });

  it("stays fast on a field built to make a scan slow", () => {
    const start = Date.now();
    mediaNamesIn("<img ".repeat(200_000));
    mediaNamesIn("[sound:".repeat(200_000));
    mediaNamesIn('<img src="'.repeat(200_000));
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("rejects a legacy map that is not an object", () => {
    expect(() => readLegacyMediaMap(text("[1]"))).toThrow(BrokenFile);
    expect(() => readLegacyMediaMap(text("nope"))).toThrow(BrokenFile);
  });
});

describe("limits", () => {
  const zstdFile = async () => {
    const { unzipSync } = await import("fflate");
    const zip = unzipSync(new Uint8Array(readFileSync(new URL("../../../tests/fixtures/apkg/basic-new.apkg", import.meta.url))));
    return zip["collection.anki21b"];
  };

  it("unpacks zstd inside the budget", async () => {
    expect(inflateZstd(await zstdFile(), new Budget(10 ** 7)).length).toBeGreaterThan(100_000);
  });

  it("stops zstd output over the budget with TooLarge", async () => {
    const file = await zstdFile();
    expect(() => inflateZstd(file, new Budget(1000))).toThrow(TooLarge);
  });

  it("throws BrokenFile for zstd data that is damaged", () => {
    expect(() => inflateZstd(bytes(1, 2, 3, 4, 5), new Budget())).toThrow(BrokenFile);
  });

  it("stops when spending goes over", () => {
    const budget = new Budget(10);
    budget.spend(10);
    expect(() => budget.spend(1)).toThrow(TooLarge);
  });
});

describe("settings", () => {
  const legacyStore = async (conf: string, crt = 1788228000, models = "{}", decks = "{}") => {
    const store = await emptyStore();
    await store.run("CREATE TABLE col (crt, conf, models, decks)");
    await store.run("INSERT INTO col VALUES (?, ?, ?, ?)", [crt, conf, models, decks]);
    return store;
  };

  it("reads ids written as text, as genanki writes them", async () => {
    const model = { id: "1607392320", name: "Norsk card", type: 0, css: "", flds: [{ name: "Norsk", ord: 0 }], tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Norsk}}", afmt: "" }] };
    const deck = { id: "2059400110", name: "Norsk", dyn: 0 };
    const { noteTypes, decks } = await readLegacyCatalog(
      await legacyStore("{}", 1788228000, JSON.stringify({ "1607392320": model }), JSON.stringify({ "2059400110": deck })),
    );
    expect(noteTypes[0].id).toBe(1607392320);
    expect(decks[0].id).toBe(2059400110);
  });

  it("calls an id that is not a whole number damaged", async () => {
    const deck = { id: "abc", name: "Norsk", dyn: 0 };
    await expect(readLegacyCatalog(await legacyStore("{}", 1788228000, "{}", JSON.stringify({ x: deck })))).rejects.toBeInstanceOf(BrokenFile);
  });

  const modernStore = async (config: Record<string, string>) => {
    const store = await emptyStore();
    await store.run("CREATE TABLE col (crt)");
    await store.run("INSERT INTO col VALUES (1788228000)");
    await store.run("CREATE TABLE config (KEY, val)");
    for (const [key, val] of Object.entries(config)) await store.run("INSERT INTO config VALUES (?, ?)", [key, text(val)]);
    for (const table of ["decks", "notetypes", "fields", "templates"]) {
      await store.run(`CREATE TABLE ${table} (id, name, kind, config, ntid, ord)`);
    }
    return store;
  };

  it("reads the three settings from old files", async () => {
    const { counter } = await readLegacyCatalog(await legacyStore('{"rollover":6,"creationOffset":-60,"schedVer":2,"other":{}}'));
    expect(counter).toEqual({ crt: 1788228000, rollover: 6, creationOffset: -60 });
  });

  it("uses the default rollover and the offset at the creation time when the file has none", async () => {
    const { counter } = await readLegacyCatalog(await legacyStore('{"schedVer":2}'));
    expect(counter.rollover).toBe(4);
    expect(counter.creationOffset).toBe(new Date(1788228000 * 1000).getTimezoneOffset());
  });

  it("ignores settings of the wrong type", async () => {
    const { counter } = await readLegacyCatalog(await legacyStore('{"rollover":"x","creationOffset":null}'));
    expect(counter.rollover).toBe(4);
  });

  it("refuses the old scheduler", async () => {
    await expect(readLegacyCatalog(await legacyStore('{"schedVer":1}'))).rejects.toBeInstanceOf(TooOld);
    await expect(readModernCatalog(await modernStore({ schedVer: "1" }))).rejects.toBeInstanceOf(TooOld);
  });

  it("does not parse settings it does not use", async () => {
    const store = await modernStore({ rollover: "5", creationOffset: "-120", junk: "{not json" });
    expect((await readModernCatalog(store)).counter).toMatchObject({ rollover: 5, creationOffset: -120 });
  });

  // `DeckConfig.Config`: field 20 is the order at insert, 34 how new cards are gathered (`deck_config.proto`).
  it.each([
    ["random places", [0xa0, 0x01, 1], true],
    ["gathered at random", [0x90, 0x02, 3], true],
    ["Anki's default", [0x48, 20], undefined],
  ])("reads the order of new cards from a preset: %s", async (_, config, mixed) => {
    const store = await modernStore({});
    await store.run("CREATE TABLE deck_config (id, config)");
    await store.run("INSERT INTO deck_config VALUES (7, ?)", [bytes(...config)]);
    // `Deck.KindContainer.normal` (field 1) with `config_id` 7.
    await store.run("INSERT INTO decks (id, name, kind) VALUES (10, 'D', ?)", [bytes(0x0a, 2, 0x08, 7)]);
    expect((await readModernCatalog(store)).decks[0].newMixed).toBe(mixed);
  });

  it("says BrokenFile when a setting it uses is not JSON", async () => {
    await expect(readModernCatalog(await modernStore({ rollover: "{not json" }))).rejects.toBeInstanceOf(BrokenFile);
  });
});

describe("review log", () => {
  it("maps a type it does not know to unknown", async () => {
    const store = await emptyStore();
    await store.run("CREATE TABLE revlog (id, cid, ease, ivl, lastIvl, factor, time, type)");
    await store.run("INSERT INTO revlog VALUES (1, 2, 3, 4, 5, 2500, 6, 9), (2, 2, 0, 0, 0, 0, 0, 4)");
    expect((await readReviews(store)).map((r) => r.kind)).toEqual(["unknown", "manual"]);
  });
});
