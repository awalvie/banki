import { describe, expect, it } from "vitest";
import { defineKeys, keyName, keyRows, mayRun, typesText } from "./keys";

const press = (key: string, mods: { ctrl?: boolean; shift?: boolean; meta?: boolean } = {}) =>
  keyName({ key, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, metaKey: !!mods.meta });

describe("keyName", () => {
  it("lowercases letters and keeps key names", () => {
    expect(press("S")).toBe("s");
    expect(press("Escape")).toBe("Escape");
  });

  it("adds Ctrl for Ctrl or Cmd", () => {
    expect(press("Enter", { ctrl: true })).toBe("Ctrl+Enter");
    expect(press("Enter", { meta: true })).toBe("Ctrl+Enter");
    expect(press("k", { ctrl: true })).toBe("Ctrl+k");
    expect(press("K", { ctrl: true, shift: true })).toBe("Ctrl+k");
  });

  it("adds Shift to key names only", () => {
    expect(press("Enter", { ctrl: true, shift: true })).toBe("Ctrl+Shift+Enter");
    expect(press("?", { shift: true })).toBe("?");
  });
});

describe("mayRun", () => {
  const base = { key: "n", ctrl: false, typing: false, dialogOpen: false, inDialog: false };

  it("runs a screen key when nothing is in the way", () => {
    expect(mayRun(base)).toBe(true);
  });

  it("is off while you type, except Esc", () => {
    expect(mayRun({ ...base, typing: true })).toBe(false);
    expect(mayRun({ ...base, key: "Escape", typing: true })).toBe(true);
  });

  it("lets a Ctrl combo through while you type, so Ctrl+K works in the search field", () => {
    expect(mayRun({ ...base, key: "k", ctrl: true, typing: true })).toBe(true);
  });

  it("runs no screen key while you type in a dialog, not even Esc or a Ctrl combo", () => {
    const typingInDialog = { ...base, typing: true, dialogOpen: true };
    expect(mayRun({ ...typingInDialog, key: "Escape" })).toBe(false);
    expect(mayRun({ ...typingInDialog, key: "k", ctrl: true })).toBe(false);
    expect(mayRun({ ...typingInDialog, key: "n" })).toBe(false);
  });

  it("is off while a dialog or menu is open, even for a Ctrl combo", () => {
    expect(mayRun({ ...base, key: "k", ctrl: true, dialogOpen: true })).toBe(false);
    expect(mayRun({ ...base, dialogOpen: true })).toBe(false);
    expect(mayRun({ ...base, key: "Escape", dialogOpen: true })).toBe(false);
  });

  it("lets a dialog's own keys run, and while typing only Ctrl combos", () => {
    const dialog = { ...base, inDialog: true, dialogOpen: true };
    expect(mayRun(dialog)).toBe(true);
    expect(mayRun({ ...dialog, typing: true })).toBe(false);
    expect(mayRun({ ...dialog, key: "Escape", typing: true })).toBe(false);
    expect(mayRun({ ...dialog, key: "Enter", ctrl: true, typing: true })).toBe(true);
  });
});

describe("keyRows", () => {
  it("lists native keys first, then the keys with words, and skips keys that share a row", () => {
    const keys = defineKeys("Review", [["a", ["A", "Do a"]], ["b", null], ["c", ["C", "Do c"]]], [["Up / Down", "Move"]]);
    expect(keyRows(keys)).toEqual([["Up / Down", "Move"], ["A", "Do a"], ["C", "Do c"]]);
  });
});

describe("keyRows order", () => {
  it("keeps the order written, even for number keys", () => {
    const keys = defineKeys("Review", [[" ", ["Space", "Show answer"]], ["1", ["1–4", "Rate"]], ["2", null]]);
    expect(keyRows(keys).map(([label]) => label)).toEqual(["Space", "1–4"]);
  });
});

describe("typesText", () => {
  const key = (k: string, mods: { ctrl?: boolean; meta?: boolean } = {}) => typesText({ key: k, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta });

  it("is true for a plain character, so a handler that opens a field does not type it there", () => {
    expect(key("e")).toBe(true);
    expect(key(" ")).toBe(true);
    expect(key("?")).toBe(true);
  });

  it("is false for named keys and Ctrl combos", () => {
    expect(key("Enter")).toBe(false);
    expect(key("Escape")).toBe(false);
    expect(key("k", { ctrl: true })).toBe(false);
    expect(key("k", { meta: true })).toBe(false);
  });
});
