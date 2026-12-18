// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Card } from "../engine";
import { CardEditor } from "./editor";

const change = vi.fn();
vi.mock("./engine-context", () => ({ useEngine: () => ({ decks: [], engine: {}, change }) }));

const card = (over: Partial<Card>): Card => ({
  id: 1, deckId: 1, front: "A ___", back: "A cat", state: "new", due: null, createdAt: 0, linked: false, paused: false, kind: "basic", ...over,
});

let root: Root | null = null;
const show = async (c: Card) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root!.render(<CardEditor deckId={1} card={c} onClose={() => {}} />));
};
const press = (init: KeyboardEventInit) => act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
  change.mockClear();
});

describe("the card editor", () => {
  it("opens a cloze card read-only, with one line why, and Ctrl+Enter saves nothing", async () => {
    await show(card({ kind: "cloze" }));
    expect(document.body.textContent).toContain("banki can't edit cloze cards yet.");
    expect(document.querySelector("input, textarea")).toBeNull();
    await press({ key: "Enter", ctrlKey: true });
    await press({ key: "Enter", ctrlKey: true, shiftKey: true });
    expect(change).not.toHaveBeenCalled();
  });

  it("tells a two-way card that both cards change", async () => {
    await show(card({ kind: "reversed", linked: true }));
    expect(document.body.textContent).toContain("Both cards change when you save.");
  });

  it("does not say it for a card on its own", async () => {
    await show(card({ kind: "basic" }));
    expect(document.body.textContent).not.toContain("Both cards change");
  });

  it("saves a basic card with Ctrl+Enter", async () => {
    change.mockResolvedValue(undefined);
    await show(card({ kind: "basic" }));
    await press({ key: "Enter", ctrlKey: true });
    expect(change).toHaveBeenCalledTimes(1);
  });
});
