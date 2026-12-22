// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Card } from "../engine";
import { EditCard } from "./deck";

const card: Card = { id: 1, deckId: 1, front: "a", back: "b", state: "new", due: null, createdAt: 0, linked: false, paused: false, starred: false, tags: [], kind: "basic", cardsChanged: 1, editable: { front: "a", back: "b" } };
const leave = vi.fn();
let stored: Card | null = card;
const engine = { cardHistory: async () => [], getCard: async () => stored, deleteCard: async () => ((stored = null), { undo: async () => card }) };
const context = {
  engine,
  flat: [{ id: 1, children: [], path: "Norsk", emoji: "x" }],
  change: async (run: (e: typeof engine) => unknown) => {
    const result = await run(engine);
    // A write reads the decks again, which makes a new list.
    context.flat = [...context.flat];
    rerender();
    return result;
  },
};
vi.mock("./engine-context", () => ({ useEngine: () => context }));
vi.mock("./route", async (original) => ({ ...(await original<typeof import("./route")>()), leave: (route: unknown) => leave(route) }));

let root: Root | null = null;
let rerender = () => {};

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
});

describe("the editor on a deck", () => {
  it("steps back once after Delete card, so the deck stays open", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.body.appendChild(document.createElement("div")));
    rerender = () => root!.render(<EditCard deckId={1} cardId={1} />);
    await act(async () => rerender());
    const remove = [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete card")!;
    await act(async () => remove.click());
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledWith({ name: "deck", id: 1 });
  });
});
