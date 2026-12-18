import { describe, expect, it } from "vitest";
import { keyName, mayRun } from "./keys";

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

  it("is off while a dialog or menu is open", () => {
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
