import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { openFile } from "../test/memory-store";
import { readApkg } from "./apkg/read-apkg";
import { canShow } from "./card-kind";
import { answerToType, speechText } from "./compare-answer";
import { rectMask, writeMasks } from "./occlusion";
import { occlusionFields, OCCLUSION_TYPE } from "./occlusion-type";

const fixture = new Uint8Array(readFileSync(new URL("../../tests/fixtures/apkg/image-occlusion.apkg", import.meta.url)));
const NOW = Date.parse("2026-12-01T10:00:00Z");
const PICTURE = { name: "paste-house.png", bytes: new Uint8Array([137, 80, 78, 71, 1]) };

const box = (n: number) => rectMask(n, { left: 0.1 * n, top: 0.1, width: 0.05, height: 0.05 }, true);

const made = async (numbers = [1, 2, 3]) => {
  const app = await testApp(NOW);
  const deck = await app.engine.createDeck("Huset");
  const cards = await app.engine.addOcclusion(deck.id, { image: PICTURE.name, masks: numbers.map(box), header: "Huset", extra: "house" }, [PICTURE]);
  return { ...app, deck, cards };
};

const progress = (app: Awaited<ReturnType<typeof made>>) => app.store.all("SELECT ord, state, due, stability, reps FROM card ORDER BY ord");

describe("imported image occlusion", () => {
  it("shows Anki's own cards: picture, asked box, the covered one and the header", async () => {
    const { engine } = await testApp(NOW);
    await engine.importApkg(fixture);
    const [deck] = await engine.listDecks();
    expect(deck).toMatchObject({ cards: 2, cannotShow: 0, newAvailable: 2 });
    const cards = (await engine.listCards(deck.id)).sort((a, b) => a.occlusion!.place - b.occlusion!.place);
    expect(cards.map((c) => [c.kind, c.front, canShow(c)])).toEqual([["occlusion", "Norge", true], ["occlusion", "Norge", true]]);
    expect(cards.map((c) => [c.occlusion!.place, c.occlusion!.count, c.occlusion!.asked.length, c.occlusion!.covered.length])).toEqual([[1, 2, 1, 1], [2, 2, 1, 1]]);
    expect(cards[0].occlusion!.image).toMatch(/^<img src="[^"]+">$/);
    expect(cards[0].occlusion!.asked).not.toEqual(cards[1].occlusion!.asked);
  });

  it("finds the fields of Anki's type from its templates, also when they are renamed", () => {
    expect(occlusionFields(OCCLUSION_TYPE)).toEqual({ occlusion: 0, image: 1, header: [2], extra: [3] });
    const renamed = (text: string) => text.replaceAll("Header", "Tittel").replaceAll("Occlusion}}", "Skjul}}");
    expect(occlusionFields({ fields: ["Tittel", "Skjul", "Image", "Back Extra"], templates: [{ front: renamed(OCCLUSION_TYPE.templates[0].front), back: renamed(OCCLUSION_TYPE.templates[0].back) }] }))
      .toEqual({ occlusion: 1, image: 2, header: [0], extra: [3] });
  });
});

describe("picture cards made here", () => {
  it("make one card per box, show them, and store the picture", async () => {
    const { engine, cards } = await made();
    expect(cards.map((c) => [c.kind, c.front, c.back, c.occlusion!.place, c.linked])).toEqual([1, 2, 3].map((n) => ["occlusion", "Huset", "house", n, true]));
    expect((await engine.media([PICTURE.name])).size).toBe(1);
    expect((await engine.listDecks())[0]).toMatchObject({ cards: 3, newAvailable: 3, cannotShow: 0 });
  });

  it("need a box", async () => {
    const { engine, deck } = await made();
    await expect(engine.addOcclusion(deck.id, { image: PICTURE.name, masks: [] })).rejects.toThrow("Draw at least one box.");
  });

  it("keep the progress of the boxes that stay, and Undo brings back a removed box with its card", async () => {
    const app = await made();
    const { engine, deck, cards } = app;
    const run = await engine.startRun(deck.id);
    for (let i = 0; i < 3; i++) await run.rate("easy");
    const before = await progress(app);
    const note = (await engine.occlusionNote(cards[0].id))!;
    // Box 2 goes, box 4 is new, box 1 moves.
    const masks = [rectMask(1, { left: 0.5, top: 0.5, width: 0.1, height: 0.1 }, true), note.masks[2], box(4)];
    const changed = await engine.editOcclusion(cards[0].id, { masks, header: "Hus" });
    expect([changed.added, changed.removed]).toEqual([1, 1]);
    const after = await progress(app);
    expect(after.map((c) => (c as { ord: number }).ord)).toEqual([0, 2, 3]);
    expect(after.slice(0, 2)).toEqual([before[0], before[2]]);
    expect(after[2]).toMatchObject({ state: "new" });
    expect((await engine.getCard(cards[0].id))!.front).toBe("Hus");

    await changed.undo();
    expect(await progress(app)).toEqual(before);
    expect((await engine.occlusionNote(cards[0].id))!.masks).toEqual(note.masks);
    expect((await engine.getCard(cards[0].id))!.front).toBe("Huset");
    expect(await app.store.all("SELECT COUNT(*) AS n FROM review")).toEqual([{ n: 3 }]);
  });

  it("have nothing to type, and read aloud only the title and the note", async () => {
    const { cards } = await made();
    expect(answerToType(cards[0], true)).toBeNull();
    // What Review reads: the two sides. No box text, no picture name.
    expect([speechText(cards[0].front), speechText(cards[0].back)]).toEqual(["Huset", "house"]);
  });

  it("let find and replace change the title and the note, never the boxes", async () => {
    const { engine, store, cards } = await made();
    const masks = (await engine.occlusionNote(cards[0].id))!.masks;
    const ids = cards.map((c) => c.id);
    // Words of the box data: nothing of it is text.
    for (const find of ["rect", "left", "paste", ".1"]) {
      expect(await engine.previewReplace(ids, { find, to: "x", matchCase: false })).toMatchObject({ cards: 0, locked: 0 });
    }
    const done = await engine.replaceText(ids, { find: "hus", to: "hjem", matchCase: false });
    expect(done.cards).toBe(3);
    expect((await engine.getCard(cards[2].id))!.front).toBe("hjemet");
    expect((await engine.occlusionNote(cards[0].id))!.masks).toEqual(masks);
    await done.undo();
    expect((await engine.getCard(cards[0].id))!.front).toBe("Huset");
    expect(await store.all("SELECT COUNT(*) AS n FROM card")).toEqual([{ n: 3 }]);
  });

  it("keep tags on the note, for every box, and Undo brings the old ones back", async () => {
    const app = await made([1]);
    const [other] = await app.engine.addOcclusion(app.deck.id, { image: PICTURE.name, masks: [box(1)], tags: ["house", " house", "kart"] });
    expect(other.tags).toEqual(["house", "kart"]);
    const changed = await app.engine.editOcclusion(other.id, { masks: [box(1), box(2)], tags: ["by"] });
    const after = (await app.engine.listCards(app.deck.id)).filter((c) => c.tags.includes("by"));
    expect(after).toHaveLength(2);
    await changed.undo();
    expect((await app.engine.getCard(other.id))!.tags).toEqual(["house", "kart"]);
  });

  it("can swap every box for a new one, and take it back", async () => {
    const app = await made([1]);
    const changed = await app.engine.editOcclusion(app.cards[0].id, { masks: [box(2)] });
    expect((await progress(app)).map((c) => (c as { ord: number }).ord)).toEqual([1]);
    await changed.undo();
    expect((await progress(app)).map((c) => (c as { ord: number }).ord)).toEqual([0]);
    expect((await app.engine.listCards(app.deck.id))[0].front).toBe("Huset");
  });

  it("do not make a deleted card again when another box changes", async () => {
    const app = await made();
    await app.engine.deleteCard(app.cards[1].id);
    const note = (await app.engine.occlusionNote(app.cards[0].id))!;
    const changed = await app.engine.editOcclusion(app.cards[0].id, { masks: note.masks });
    expect([changed.added, changed.removed]).toEqual([0, 0]);
    expect(await progress(app)).toHaveLength(2);
  });

  it("export as Anki's own note type, and an import of that file gives the same cards", async () => {
    const { engine, deck, cards } = await made();
    const bytes = await engine.exportApkg(deck.id);
    const col = await readApkg(bytes, { openStore: openFile });
    expect(col.noteTypes.map((t) => [t.name, t.kind, t.fields, t.source.originalStockKind])).toEqual([["Image Occlusion", "cloze", OCCLUSION_TYPE.fields, 6]]);
    expect(col.notes[0].fields[0]).toBe(writeMasks([1, 2, 3].map(box)));
    expect([...col.media.keys()]).toEqual([PICTURE.name]);

    const other = await testApp(NOW);
    await other.engine.importApkg(bytes);
    const [imported] = await other.engine.listDecks();
    const shape = (c: (typeof cards)[number]) => ({ kind: c.kind, front: c.front, back: c.back, occlusion: c.occlusion });
    expect((await other.engine.listCards(imported.id)).map(shape)).toEqual(cards.map(shape));
    // And back into the banki that made it: nothing to change.
    const again = await engine.importApkg(bytes, { ifHere: "update" });
    expect(again.update).toMatchObject({ added: 0, skipped: 0 });
  });
});

describe("search after a picture card changes", () => {
  it("finds the new words after an edit, and the old ones after Undo", async () => {
    const { engine, deck, cards } = await made();
    expect(await engine.countCards(deck.id, "huset")).toBe(3);
    const changed = await engine.editOcclusion(cards[0].id, { masks: [box(1), box(2), box(4)], header: "Hytta" });
    expect(await engine.countCards(deck.id, "hytta")).toBe(3);
    expect(await engine.countCards(deck.id, "huset")).toBe(0);
    await changed.undo();
    expect(await engine.countCards(deck.id, "huset")).toBe(3);
    expect(await engine.countCards(deck.id, "hytta")).toBe(0);
  });
});
