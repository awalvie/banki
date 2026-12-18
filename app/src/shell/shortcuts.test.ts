// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SHORTCUTS } from "./shortcuts";

const keysOf = (group: string) => SHORTCUTS.find(([name]) => name === group)?.[1].map(([key]) => key) ?? [];

/** The keyboard table of the PRD ("Keyboard paths"), one row per screen. */
const PRD: Record<string, string[]> = {
  Everywhere: ["Ctrl+K", "?"],
  Decks: ["Up / Down", "Enter", "→", "N", "I"],
  Review: ["Space", "1–4", "Z", "E", "R", "Esc"],
  Deck: ["/", "Up / Down", "Enter", "S", "N"],
  "Card editor": ["Tab", "Ctrl+Enter", "Esc"],
};

describe("SHORTCUTS", () => {
  it.each(Object.entries(PRD))("lists every %s key of the PRD", (group, keys) => {
    for (const key of keys) expect(keysOf(group)).toContain(key);
  });

  it("has no group twice", () => {
    const names = SHORTCUTS.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
  });
});
