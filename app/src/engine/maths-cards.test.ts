import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testApp } from "../test/app";
import { canShow } from "./card-kind";
import { flatDecks } from "./engine";

/* Cards with maths (issue #37). `maths.apkg` is made with real Anki (`build_maths` in the fixture script). */
const bytes = new Uint8Array(readFileSync(new URL("../../tests/fixtures/apkg/maths.apkg", import.meta.url)));

const load = async () => {
  const app = await testApp(Date.parse("2026-12-01T10:00:00Z"));
  const result = await app.engine.importApkg(bytes);
  const cards = (await Promise.all(flatDecks(await app.engine.listDecks()).map((d) => app.engine.listCards(d.id)))).flat();
  return { ...app, result, cards };
};

describe("maths cards", () => {
  it("shows them all but the drawing in LaTeX, with the source as Anki stored it", async () => {
    const { cards, result } = await load();
    expect(result.decks[0]).toMatchObject({ cards: 10, cannotShow: 1 });
    expect(cards.filter((c) => !canShow(c)).map((c) => c.front)).toEqual(["A drawing in LaTeX"]);
    const back = (front: string) => cards.find((c) => c.front === front)!.back;
    expect(back(String.raw`Area of a circle with radius \(r\)?`)).toBe(String.raw`\(A = \pi r^2\)`);
    expect(back("Pythagoras")).toBe(String.raw`\[a^2 + b^2 = c^2\]`);
  });

  it("finds a card by the source of its formula", async () => {
    const { cards, engine } = await load();
    const [deck] = await engine.listDecks();
    const hits = await engine.listCards(deck.id, "a = \\pi r^2");
    expect(hits.map((c) => c.id)).toEqual([cards.find((c) => c.front.startsWith("Area"))!.id]);
  });
});
