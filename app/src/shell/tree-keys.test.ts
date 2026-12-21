// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Button, Tree, TreeItem, TreeItemContent } from "react-aria-components";
import { afterEach, describe, expect, it } from "vitest";
import { NO_TYPE_AHEAD, TAB_NAVIGATION } from "./tree-keys";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A tree of one leaf row that holds a button, the shape of a deck row. Gives back the row and how many Right presses reached the window. */
async function render(props: object) {
  const host = document.body.appendChild(document.createElement("div"));
  const item = (id: string) => h(TreeItem, { id, textValue: id, children: h(TreeItemContent, null, h("div", null, h(Button, null, `Study ${id}`))) });
  await act(async () => createRoot(host).render(h(Tree, { "aria-label": "Decks", ...props }, item("a"), item("b"))));
  const row = host.querySelector<HTMLElement>('[role="row"]')!;
  let reached = 0;
  window.addEventListener("keydown", (e) => e.key === "ArrowRight" && reached++, { once: true });
  await act(async () => row.focus());
  await act(async () => void row.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  return { row, reached };
}

afterEach(() => void (document.body.innerHTML = ""));

describe("Right arrow in the deck tree", () => {
  it("is left to the screen's keys: focus stays on the row and the key reaches the window", async () => {
    const { row, reached } = await render(TAB_NAVIGATION);
    expect(document.activeElement).toBe(row);
    expect(reached).toBe(1);
  });

  it("would move focus into the row's button without the prop, which is why the prop is passed", async () => {
    const { row, reached } = await render({});
    expect(document.activeElement).not.toBe(row);
    expect(reached).toBe(0);
  });
});

describe("letters in the deck tree", () => {
  const press = async (props: object) => {
    const { row } = await render(props);
    await act(async () => void row.dispatchEvent(new KeyboardEvent("keydown", { key: "b", bubbles: true })));
    return document.activeElement === row;
  };

  it("leave focus where it is, so they can be screen keys", async () => {
    expect(await press({ ...TAB_NAVIGATION, ...NO_TYPE_AHEAD })).toBe(true);
  });

  it("would jump to another row without the prop", async () => {
    expect(await press(TAB_NAVIGATION)).toBe(false);
  });
});
