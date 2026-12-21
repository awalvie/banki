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

  const type = (el: HTMLTextAreaElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const areas = () => [...document.querySelectorAll("textarea")];
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;

  it("opens a plain field as text, and writes back only the field you changed", async () => {
    const editCard = vi.fn();
    change.mockImplementation(async (run) => run({ editCard }));
    await show(card({ front: "a<div>&lt;b&gt;</div>", back: "x&nbsp;y" }));
    expect(areas().map((a) => a.value)).toEqual(["a\n<b>", "x\u00a0y"]);
    await type(areas()[1], "one & <two>\nthree");
    await press({ key: "Enter", ctrlKey: true });
    expect(editCard).toHaveBeenCalledWith(1, { back: "one &amp; &lt;two&gt;<br>three" });
  });

  it("keeps the source of a field with formatting, and says so once", async () => {
    await show(card({ front: "<b>a</b>", back: '<i>b</i><img src="hus.png" alt="hus">' }));
    expect(areas().map((a) => a.value)).toEqual(["<b>a</b>", '<i>b</i><img src="hus.png" alt="hus">']);
    expect(document.body.textContent!.split("This card has formatting. Keep the tags to keep it.")).toHaveLength(2);
    expect(document.querySelector(".bk-field-images")).not.toBeNull();
  });

  it("names an empty field only after you leave it or try to save", async () => {
    await show(card({ front: "a", back: "b" }));
    await type(areas()[1], "");
    expect(document.body.textContent).not.toContain("Write something on the back.");
    await press({ key: "Enter", ctrlKey: true });
    expect(document.body.textContent).toContain("Write something on the back.");
    expect(change).not.toHaveBeenCalled();
  });

  it("asks before it drops a change, with the focus on Keep editing", async () => {
    await show(card({}));
    await type(areas()[0], "new");
    await act(async () => button("Cancel").click());
    expect(document.activeElement).toBe(button("Keep editing"));
    expect(button("Discard").className).toContain("btn-danger");
  });

  it("saves a basic card with Ctrl+Enter", async () => {
    change.mockResolvedValue(undefined);
    await show(card({ kind: "basic" }));
    await press({ key: "Enter", ctrlKey: true });
    expect(change).toHaveBeenCalledTimes(1);
  });
});
