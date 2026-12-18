import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { BrokenFile, NotAnAnkiDeck } from "./errors";
import { readApkg } from "./read-apkg";
import type { Progress, ReadCard, ReadCollection, ReadDeck } from "./types";

const wasm = readFileSync(createRequire(import.meta.url).resolve("wa-sqlite/dist/wa-sqlite.wasm"));
const fixtures = new URL("../../../tests/fixtures/apkg/", import.meta.url);
const bytesOf = (name: string) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const read = (name: string, opts: { onProgress?: (p: Progress) => void; signal?: AbortSignal } = {}) =>
  readApkg(bytesOf(name), { wasm, ...opts });

interface ManifestCard {
  front: string;
  deck: string;
  ord: number;
  type: number;
  queue: number;
  ivl: number;
  reps: number;
  lapses: number;
  dueInDays?: number;
  newPosition?: number;
  s?: number;
  d?: number;
}
interface ManifestFile {
  withScheduling: boolean;
  exportedAt: string;
  cards: ManifestCard[];
}
const manifest: Record<string, ManifestFile & { note?: string }> = JSON.parse(
  readFileSync(new URL("manifest.json", fixtures), "utf8"),
);
const deckFiles = Object.entries(manifest).filter(([, m]) => !m.note);

const DAY = 86_400_000;

/** Full names (`Parent::Child`) of every deck in the tree, by id. */
const deckNames = (decks: ReadDeck[], parent = ""): Map<number, string> => {
  const names = new Map<number, string>();
  for (const deck of decks) {
    const full = parent ? `${parent}::${deck.name}` : deck.name;
    if (deck.id !== null) names.set(deck.id, full);
    for (const [id, name] of deckNames(deck.children, full)) names.set(id, name);
  }
  return names;
};

const frontOf = (col: ReadCollection, card: ReadCard) =>
  col.notes.find((n) => n.id === card.noteId)!.fields[0];

const findCard = (col: ReadCollection, front: string, ord: number) =>
  col.cards.find((c) => frontOf(col, c) === front && c.template === ord);

/** Due dates as the manifest gives them: days from the export time (it falls at midday, local). */
const daysFromExport = (card: ReadCard, exportedAt: string) =>
  card.state === "new" ? undefined : Math.round((card.dueAt - Date.parse(exportedAt)) / DAY) + 0; // + 0 turns -0 into 0

describe.each(deckFiles)("%s", (name, expected) => {
  it("reads every card the way Anki read it", async () => {
    const col = await read(name);
    const names = deckNames(col.decks);
    expect(col.cards).toHaveLength(expected.cards.length);
    for (const want of expected.cards) {
      const card = findCard(col, want.front, want.ord);
      expect(card, want.front).toBeDefined();
      expect(names.get(card!.deckId), want.front).toBe(want.deck);
      expect(card!.state).toBe(["new", "learning", "review", "relearning"][want.type]);
      expect(card!.suspended).toBe(want.queue === -1);
      expect(card!.interval).toBe(want.ivl);
      expect(card!.reps).toBe(want.reps);
      expect(card!.lapses).toBe(want.lapses);
      expect(daysFromExport(card!, expected.exportedAt)).toBe(want.dueInDays);
      if (card!.state === "new") expect(card!.position).toBe(want.newPosition);
      if (want.s === undefined) expect(card!.memory).toBeNull();
      else {
        expect(card!.memory!.stability).toBeCloseTo(want.s, 4);
        expect(card!.memory!.difficulty).toBeCloseTo(want.d!, 4);
      }
    }
  });

  it("says whether any card has been studied", async () => {
    const col = await read(name);
    expect(col.hasScheduling).toBe(expected.cards.some((c) => c.queue !== 0));
  });
});

describe("the same deck in new and old format", () => {
  it.each([
    ["basic-new.apkg", "basic-legacy.apkg"],
    ["fsrs-new.apkg", "fsrs-legacy.apkg"],
    ["collection.colpkg", "collection-legacy.colpkg"],
  ])("%s and %s read to the same cards", async (a, b) => {
    const [x, y] = await Promise.all([read(a), read(b)]);
    // Ids differ between the two exports; everything else must match.
    const view = (col: ReadCollection) =>
      col.cards
        .map((card) => ({ front: frontOf(col, card), ...card, id: 0, noteId: 0, deckId: 0 }))
        .sort((p, q) => p.front.localeCompare(q.front));
    expect(view(x)).toEqual(view(y));
    expect(x.reviews.map((r) => r.rating)).toEqual(y.reviews.map((r) => r.rating));
    const types = (col: ReadCollection) =>
      col.noteTypes.map((t) => ({ ...t, id: 0 })).sort((p, q) => p.name.localeCompare(q.name));
    expect(types(x)).toEqual(types(y));
  });
});

describe("collection parts", () => {
  it("reads the review log", async () => {
    const col = await read("basic-new.apkg");
    expect(col.reviews).toHaveLength(6);
    expect(col.reviews[0]).toMatchObject({ rating: 3, kind: "learning", interval: 1, lastInterval: 0 });
    expect(col.reviews[1]).toMatchObject({ rating: 3, kind: "review", interval: 5, lastInterval: 1 });
    expect((await read("basic-no-scheduling.apkg")).reviews).toEqual([]);
    expect((await read("basic-legacy.apkg")).reviews).toHaveLength(6);
  });

  it("reads a note type with its fields, templates and css", async () => {
    const col = await read("basic-new.apkg");
    expect(col.noteTypes).toHaveLength(1);
    expect(col.noteTypes[0]).toMatchObject({
      name: "Basic",
      kind: "normal",
      fields: ["Front", "Back"],
      templates: [{ name: "Card 1", front: "{{Front}}" }],
    });
    expect(col.noteTypes[0].templates[0].back).toContain("{{Back}}");
    expect(col.noteTypes[0].css).toContain(".card");
  });

  it("reads notes with guid, fields, tags and change time", async () => {
    const col = await read("basic-new.apkg");
    const note = col.notes.find((n) => n.fields[0] === "huske")!;
    expect(note.fields).toEqual(["huske", "to remember"]);
    expect(note.guid).toMatch(/\S{10}/);
    expect(note.tags).toEqual([]);
    expect(note.noteTypeId).toBe(col.noteTypes[0].id);
    expect(note.modifiedAt).toBe(1788249600 * 1000);
  });

  it("marks cloze note types", async () => {
    const col = await read("cloze.apkg");
    expect(col.noteTypes.map((t) => t.kind)).toEqual(["cloze"]);
  });

  it("reads the newer text of a re-imported note", async () => {
    const [v1, v2] = await Promise.all([read("reimport-v1.apkg"), read("reimport-v2.apkg")]);
    const kanskje = (col: ReadCollection) => col.notes.find((n) => n.fields[0] === "kanskje")!;
    expect(kanskje(v1).guid).toBe(kanskje(v2).guid);
    expect(kanskje(v2).fields[1]).toBe("perhaps");
    expect(kanskje(v2).modifiedAt).toBeGreaterThan(kanskje(v1).modifiedAt);
  });

  it("splits Parent::Child names into a tree", async () => {
    const col = await read("subdecks.apkg");
    const norsk = col.decks.find((d) => d.name === "Norsk")!;
    expect(norsk.children.map((d) => d.name)).toEqual(["Substantiv", "Verb"]);
    expect(norsk.children.every((d) => d.id !== null && d.children.length === 0)).toBe(true);
  });

  it("keeps a filtered deck out of the tree and puts its card in the home deck", async () => {
    const col = await read("collection.colpkg");
    expect(col.decks.map((d) => d.name).sort()).toEqual(["Default", "Norsk ord"]);
    expect(deckNames(col.decks).get(findCard(col, "kanskje", 0)!.deckId)).toBe("Norsk ord");
  });
});

describe("media", () => {
  it("reads files and names the ones the file does not hold", async () => {
    const col = await read("media.apkg");
    expect([...col.media.keys()].sort()).toEqual(["hus.png", "huske.wav"]);
    expect(Array.from(col.media.get("hus.png")!.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    expect(new TextDecoder().decode(col.media.get("huske.wav")!.subarray(0, 4))).toBe("RIFF");
    expect(col.missingMedia).toEqual(["mangler.png"]);
  });

  it("has no media and none missing in a plain deck", async () => {
    const col = await read("basic-new.apkg");
    expect(col.media.size).toBe(0);
    expect(col.missingMedia).toEqual([]);
  });

  it("reads the image of an image occlusion deck", async () => {
    expect((await read("image-occlusion.apkg")).media.size).toBe(1);
  });
});

describe("progress and cancel", () => {
  it("counts cards and media files up to the total", async () => {
    const seen: Progress[] = [];
    await read("media.apkg", { onProgress: (p) => seen.push(p) });
    expect(seen.filter((p) => p.step === "cards").at(-1)).toEqual({ step: "cards", done: 3, total: 3 });
    expect(seen.filter((p) => p.step === "media").at(-1)).toEqual({ step: "media", done: 2, total: 2 });
  });

  it("throws an abort error when the signal is already aborted", async () => {
    await expect(read("basic-new.apkg", { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("throws an abort error when the signal fires during the read", async () => {
    const controller = new AbortController();
    const result = read("media.apkg", { signal: controller.signal, onProgress: () => controller.abort() });
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("bad files", () => {
  it("says a text file is not an Anki deck", async () => {
    await expect(read("not-a-deck.txt")).rejects.toBeInstanceOf(NotAnAnkiDeck);
  });

  it("says a zip without a collection is not an Anki deck", async () => {
    const zip = zipSync({ "hello.txt": new TextEncoder().encode("hi") });
    await expect(readApkg(zip, { wasm })).rejects.toBeInstanceOf(NotAnAnkiDeck);
  });

  it("says a cut-off file is broken", async () => {
    await expect(read("cut-off.apkg")).rejects.toBeInstanceOf(BrokenFile);
  });

  it("says a collection that is not a database is broken", async () => {
    const zip = zipSync({ "collection.anki2": new Uint8Array(4096).fill(7) });
    await expect(readApkg(zip, { wasm })).rejects.toBeInstanceOf(BrokenFile);
  });
});
