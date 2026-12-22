// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Card } from "../engine";
import { CardEditor } from "./editor";

const change = vi.fn();
const note = { fields: [{ at: 0, name: "Text", value: "{{c1::Oslo}} is the capital", cloze: true }, { at: 1, name: "Back Extra", value: "", cloze: false }], numbers: [1], number: 1 };
const engine = { clozeNote: async () => note, sameFront: async () => null, cardHistory: async () => [] };
vi.mock("./engine-context", () => ({ useEngine: () => ({ decks: [], flat: [], engine, change }) }));

const card = (over: Partial<Card>): Card => ({
  id: 1, deckId: 1, front: "A ___", back: "A cat", state: "new", due: null, createdAt: 0, linked: false, paused: false, starred: false, tags: [], kind: "basic", cardsChanged: over.linked ? 2 : 1,
  editable: over.kind === "cloze" || over.kind === "other" ? { front: null, back: null } : { front: over.front ?? "A ___", back: over.back ?? "A cat" }, ...over,
});

let root: Root | null = null;
const show = async (c: Card | undefined, onClose: () => void = () => {}) => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root!.render(<CardEditor deckId={1} card={c} onClose={onClose} />));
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
  it("opens a card banki cannot edit read-only, with one line why, and Ctrl+Enter saves nothing", async () => {
    await show(card({ kind: "other" }));
    expect(document.body.textContent).toContain("banki can't edit this card type yet.");
    // No text fields: only its tags can change.
    expect(document.querySelector("textarea")).toBeNull();
    expect([...document.querySelectorAll("input")].map((i) => i.placeholder)).toEqual(["Spaces between tags"]);
    await press({ key: "Enter", ctrlKey: true });
    await press({ key: "Enter", ctrlKey: true, shiftKey: true });
    expect(change).not.toHaveBeenCalled();
  });

  it("opens a cloze card with its text and blanks, and says which card goes", async () => {
    await show(card({ kind: "cloze" }));
    const [text] = document.querySelectorAll("textarea");
    expect(text.value).toBe("{{c1::Oslo}} is the capital");
    // One blank is one card: that needs no words.
    expect(document.body.textContent).not.toContain("for each blank.");
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Remove blank 1: Oslo"]')!.click());
    expect(text.value).toBe("Oslo is the capital");
    expect(document.body.textContent).toContain("The card for blank 1 goes when you save.");
    await press({ key: "Enter", ctrlKey: true });
    expect(change).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Hide at least one word.");
  });

  it("shows a side it cannot edit as text, and writes only the other one", async () => {
    await show(card({ back: "<div>A cat</div><div>En katt sover</div>", editable: { front: "A ___", back: null } }));
    expect(document.querySelectorAll("textarea")).toHaveLength(1);
    expect(document.body.textContent).toContain("banki can't edit this side yet.");
    expect(document.body.textContent).toContain("En katt sover");
    await act(async () => {
      const [front] = document.querySelectorAll("textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(front, "A dog");
      front.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press({ key: "Enter", ctrlKey: true });
    const editCard = vi.fn();
    change.mock.calls[0][0]({ editCard });
    expect(editCard).toHaveBeenCalledWith(1, { front: "A dog" });
  });

  it("tells a two-way card that both cards change", async () => {
    await show(card({ kind: "reversed", linked: true }));
    expect(document.body.textContent).toContain("Both cards change when you save.");
  });

  it("says how many cards change when there are more than two", async () => {
    await show(card({ linked: true, cardsChanged: 3 }));
    expect(document.body.textContent).toContain("All 3 cards change when you save.");
  });

  it("opens the stored field of a side that has words of its template", async () => {
    await show(card({ front: "Capital of Norway?", editable: { front: "Norway", back: "A cat" } }));
    expect(document.querySelector("textarea")!.value).toBe("Norway");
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
    await show(card({ front: "<b>a</b>", back: '<i>b <img src="hus.png" alt="hus"> c</i>' }));
    expect(areas().map((a) => a.value)).toEqual(["<b>a</b>", '<i>b <img src="hus.png" alt="hus"> c</i>']);
    expect(document.body.textContent!.split("Keep the <…> marks to keep the formatting.")).toHaveLength(2);
    // Each formatted side shows as on the card, and follows what you type.
    const shown = (side: string) => document.querySelector(`[aria-label="${side} as the card shows it"]`)!;
    expect(shown("Back").querySelector("img")).not.toBeNull();
    await type(areas()[0], "<b>new</b><script>x()</script>");
    expect(shown("Front").querySelector("b")!.textContent).toBe("new");
    expect(shown("Front").querySelector("script")).toBeNull();
  });

  const remove = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it("shows a picture and a sound apart from the text, and keeps them when the text changes", async () => {
    const editCard = vi.fn();
    change.mockImplementation(async (run) => run({ editCard }));
    await show(card({ back: 'house [sound:hus.mp3]<br><img src="hus.png">' }));
    expect(areas()[1].value).toBe("house");
    expect(document.querySelectorAll(".bk-pic")).toHaveLength(1);
    expect(document.querySelectorAll(".bk-snd")).toHaveLength(1);
    await type(areas()[1], "a house");
    await press({ key: "Enter", ctrlKey: true });
    expect(editCard).toHaveBeenCalledWith(1, { back: 'a house<br>[sound:hus.mp3]<br><img src="hus.png">' });
  });

  it("removes a picture, and a side left with nothing is empty", async () => {
    const editCard = vi.fn();
    change.mockImplementation(async (run) => run({ editCard }));
    await show(card({ front: '<img src="hus.png">' }));
    expect(areas()[0].value).toBe("");
    await act(async () => remove("Remove picture 1 from the front").click());
    await press({ key: "Enter", ctrlKey: true });
    expect(document.body.textContent).toContain("Write something on the front.");
    expect(editCard).not.toHaveBeenCalled();
  });

  it("asks back to front only when the box is on, and keeps the box for the next card", async () => {
    const addCard = vi.fn();
    change.mockImplementation(async (run) => run({ addCard }));
    await show(undefined);
    const box = () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const add = async () => {
      await type(areas()[0], "huske");
      await type(areas()[1], "to remember");
      await press({ key: "Enter", ctrlKey: true, shiftKey: true });
    };
    await add();
    await act(async () => box().click());
    await add();
    expect(box().checked).toBe(true);
    await add();
    expect(addCard.mock.calls.map((c) => c[2].reversed)).toEqual([false, true, true]);
  });

  it("has no back to front box on a card that is there", async () => {
    await show(card({}));
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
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
    // React Aria moves the focus a frame later after a click like this one.
    await act(async () => void (await new Promise((done) => setTimeout(done, 50))));
    expect(document.activeElement).toBe(button("Keep editing"));
    expect(button("Discard").className).toContain("btn-danger");
  });

  it("pauses a card and closes, and offers Unpause card on a paused one", async () => {
    const setPaused = vi.fn();
    change.mockImplementation(async (run) => run({ setPaused }));
    const onClose = vi.fn();
    await show(card({ kind: "cloze" }), onClose);
    await act(async () => button("Pause card").click());
    expect(setPaused).toHaveBeenCalledWith([1], true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(button("Unpause card")).toBeDefined();
  });

  it("stays open on Pause card when you have typed something", async () => {
    change.mockImplementation(async (run) => run({ setPaused: vi.fn() }));
    const onClose = vi.fn();
    await show(card({}), onClose);
    await type(areas()[0], "new");
    await act(async () => button("Pause card").click());
    expect(onClose).not.toHaveBeenCalled();
    expect(areas()[0].value).toBe("new");
    expect(document.body.textContent).toContain("Paused, so it stays out of review.");
  });

  it("saves a basic card with Ctrl+Enter", async () => {
    change.mockResolvedValue(undefined);
    await show(card({ kind: "basic" }));
    await press({ key: "Enter", ctrlKey: true });
    expect(change).toHaveBeenCalledTimes(1);
  });
});
