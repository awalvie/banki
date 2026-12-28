import { describe, expect, it } from "vitest";
import type { FlatDeck } from "../engine";
import { buildCommands, currentDeckId, matchScore } from "./commands";

const deck = (id: number, name: string, path = name) => ({ id, name, path, emoji: "📚" }) as FlatDeck;
const decks = [deck(1, "Norsk ord"), deck(2, "World capitals"), deck(3, "Verb", "Norsk ord::Verb")];
const build = (over: Partial<Parameters<typeof buildCommands>[0]> = {}) =>
  buildCommands({ decks, targetId: null, theme: "system", ...over });
const find = (id: string, list = build()) => list.find((c) => c.id === id);

describe("buildCommands", () => {
  it("lists a go-to command for every deck", () => {
    const goTo = build().filter((c) => c.group === "decks");
    expect(goTo.map((c) => c.label)).toEqual(["📚 Norsk ord", "📚 World capitals", "📚 Norsk ord › Verb"]);
    expect(goTo[1].action).toEqual({ kind: "go", route: { name: "deck", id: 2 } });
  });

  it("offers the install only when the browser does", () => {
    expect(find("install")).toBeUndefined();
    expect(find("install", build({ canInstall: true }))?.action).toEqual({ kind: "install" });
  });

  it("imports", () => {
    expect(find("import")?.action).toEqual({ kind: "go", route: { name: "import" } });
  });

  it("opens Progress, for all decks and for the current one", () => {
    expect(find("progress")?.action).toEqual({ kind: "go", route: { name: "progress" } });
    expect(find("deck-progress")).toBeUndefined();
    const row = find("deck-progress", build({ targetId: 3 }));
    expect(row?.label).toBe("Progress of Norsk ord › Verb");
    expect(row?.action).toEqual({ kind: "go", route: { name: "progress", id: 3 } });
  });

  it("adds a card to the current deck", () => {
    const add = find("add-card", build({ targetId: 2 }));
    expect(add?.label).toBe("Add card to World capitals");
    expect(add?.action).toEqual({ kind: "go", route: { name: "deck", id: 2, card: "new" } });
  });

  it("adds a card to the first deck when none is current, and not at all with no decks", () => {
    expect(find("add-card")?.label).toBe("Add card to Norsk ord");
    expect(find("add-card", build({ targetId: 99 }))?.label).toBe("Add card to Norsk ord");
    expect(find("add-card", build({ decks: [] }))).toBeUndefined();
  });

  it("imports to the current deck, and shows no row without one", () => {
    expect(find("import-to", build({ targetId: 2 }))).toMatchObject({ label: "Import to World capitals", action: { kind: "go", route: { name: "list", deck: 2 } } });
    expect(find("import-to")).toBeUndefined();
  });

  it("exports the current deck, and shows no row without one", () => {
    const row = find("export", build({ targetId: 3 }));
    expect(row?.label).toBe("Export Norsk ord › Verb to Anki");
    expect(row?.action).toEqual({ kind: "export", deck: { id: 3, name: "Verb" } });
    expect(find("export")).toBeUndefined();
  });

  it("changes the theme and shows the current one", () => {
    expect(find("theme")?.action).toEqual({ kind: "theme" });
    expect(find("theme", build({ theme: "dark" }))?.note).toBe("Dark");
  });

  it("opens the keys list", () => {
    expect(find("shortcuts")?.action).toEqual({ kind: "shortcuts" });
    expect(find("backup")?.action).toEqual({ kind: "backup" });
  });
});

describe("currentDeckId", () => {
  it("is the deck on screen in Deck and Review", () => {
    expect(currentDeckId({ name: "deck", id: 4 }, 9)).toBe(4);
    expect(currentDeckId({ name: "review", id: 5 }, 9)).toBe(5);
    expect(currentDeckId({ name: "progress", id: 6 }, 9)).toBe(6);
    expect(currentDeckId({ name: "progress" }, 9)).toBeNull();
  });

  it("is the deck with focus on Decks, and nothing on other screens, so an old focus cannot leak", () => {
    expect(currentDeckId({ name: "decks" }, 9)).toBe(9);
    expect(currentDeckId({ name: "decks" }, null)).toBeNull();
    expect(currentDeckId({ name: "import" }, 9)).toBeNull();
    expect(currentDeckId({ name: "done" }, 9)).toBeNull();
  });
});

describe("matchScore", () => {
  const score = (search: string, label: string) => matchScore(search, [label]);
  it("takes the start of a word and part of a word, not scattered letters", () => {
    expect(score("norw", "📚 Birds of Norway")).toBe(1);
    expect(score("orway", "📚 Birds of Norway")).toBe(0.5);
    expect(score("norw", "📚 Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbau")).toBe(0);
  });
  it("needs every word you type", () => {
    expect(score("add norsk", "Add card to Norsk ord")).toBe(1);
    expect(score("add kaffe", "Add card to Norsk ord")).toBe(0);
  });
  it("reads signs as text", () => {
    expect(score("(2)", "📚 Norsk (2)")).toBe(1);
  });
});
