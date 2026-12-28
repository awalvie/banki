import { describe, expect, it } from "vitest";
import { hidesNav, href, makeNav, parseRoute } from "./route";

describe("parseRoute", () => {
  it("opens Decks when the hash is empty or unknown", () => {
    expect(parseRoute("")).toEqual({ name: "decks" });
    expect(parseRoute("#/nope")).toEqual({ name: "decks" });
  });

  it("reads the screens", () => {
    expect(parseRoute("#/import")).toEqual({ name: "import" });
    expect(parseRoute("#/imported")).toEqual({ name: "imported" });
    expect(parseRoute("#/import/list")).toEqual({ name: "list" });
    expect(href({ name: "list" })).toBe("#/import/list");
    expect(parseRoute("#/deck/3/import")).toEqual({ name: "list", deck: 3 });
    expect(href({ name: "list", deck: 3 })).toBe("#/deck/3/import");
    expect(parseRoute("#/deck/3")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/review/12")).toEqual({ name: "review", id: 12 });
    expect(parseRoute("#/done")).toEqual({ name: "done" });
    expect(parseRoute("#/settings")).toEqual({ name: "settings" });
  });

  it("reads Progress, for all decks or one", () => {
    expect(parseRoute("#/progress")).toEqual({ name: "progress" });
    expect(parseRoute("#/progress/3")).toEqual({ name: "progress", id: 3 });
    expect(parseRoute("#/progress/x")).toEqual({ name: "progress" });
    expect(href({ name: "progress" })).toBe("#/progress");
    expect(href({ name: "progress", id: 3 })).toBe("#/progress/3");
    expect(hidesNav(parseRoute("#/progress"))).toBe(false);
  });

  it("falls back to Decks when the deck id is missing or not a number", () => {
    expect(parseRoute("#/deck")).toEqual({ name: "decks" });
    expect(parseRoute("#/deck/abc")).toEqual({ name: "decks" });
  });

  it("reads the card editor on a deck", () => {
    expect(parseRoute("#/deck/3/add")).toEqual({ name: "deck", id: 3, card: "new" });
    expect(parseRoute("#/deck/3/card/7")).toEqual({ name: "deck", id: 3, card: 7 });
  });

  it("shows the deck alone when the card is missing or not a number", () => {
    expect(parseRoute("#/deck/3/card")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/deck/3/card/x")).toEqual({ name: "deck", id: 3 });
    expect(parseRoute("#/deck/3/other")).toEqual({ name: "deck", id: 3 });
  });

  it("hides the nav on Review, Done and the import result only", () => {
    expect(hidesNav(parseRoute("#/review/1"))).toBe(true);
    expect(hidesNav(parseRoute("#/done"))).toBe(true);
    expect(hidesNav(parseRoute("#/imported"))).toBe(false);
    expect(hidesNav(parseRoute("#/import"))).toBe(false);
    expect(hidesNav(parseRoute("#/decks"))).toBe(false);
  });
});

describe("href", () => {
  it("writes the address parseRoute reads", () => {
    for (const hash of ["#/decks", "#/import", "#/imported", "#/done", "#/review/4", "#/deck/3", "#/deck/3/add", "#/deck/3/card/7"]) {
      expect(href(parseRoute(hash))).toBe(hash);
    }
  });
});

describe("moving between screens", () => {
  const fake = () => {
    const log: string[] = [];
    const win = {
      location: {
        set hash(h: string) { log.push(`hash ${h}`); },
        get hash() { return ""; },
        replace: (url: string) => log.push(`replace ${url}`),
      },
      history: {
        state: null as unknown,
        back: () => log.push("back"),
        replaceState: (state: unknown) => { log.push("mark"); win.history.state = state; },
      },
    };
    return { log, win, nav: makeNav(() => win) };
  };

  it("opens a screen as a new entry and marks it", () => {
    const { log, nav } = fake();
    nav.go({ name: "deck", id: 3, card: "new" });
    expect(log).toEqual(["hash #/deck/3/add", "mark"]);
  });

  it("closes an editor that was opened by go with Back", () => {
    const { log, nav } = fake();
    nav.go({ name: "deck", id: 3, card: 7 });
    log.length = 0;
    nav.leave({ name: "deck", id: 3 });
    expect(log).toEqual(["back"]);
  });

  it("keeps the mark on a screen that takes the place of one of ours", () => {
    const { log, win, nav } = fake();
    win.history.state = { banki: true };
    nav.replace({ name: "deck", id: 3, card: 7 });
    expect(log).toEqual(["replace #/deck/3/card/7", "mark"]);
  });

  it("closes an editor that was opened by a link by opening the deck in its place", () => {
    const { log, nav } = fake();
    nav.leave({ name: "deck", id: 3 });
    expect(log).toEqual(["replace #/deck/3"]);
  });
});
