import { describe, expect, it } from "vitest";
import { keyName } from "./keys";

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
