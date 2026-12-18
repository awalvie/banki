import { describe, expect, it } from "vitest";
import type { ReadNoteType } from "../apkg/types";
import { noteKindOf } from "./note-kind";

const type = (front: string, back = "{{Back}}", over: Partial<ReadNoteType> = {}): ReadNoteType => ({
  id: 1,
  name: "T",
  kind: "normal",
  fields: ["Front", "Back"],
  templates: [{ name: "Card 1", front, back }],
  css: "",
  source: { config: new Uint8Array(), originalStockKind: 1 },
  ...over,
});

describe("noteKindOf", () => {
  it("calls a plain two-field type basic", () => {
    expect(noteKindOf(type("{{Front}}"))).toBe("basic");
  });
  it.each([
    ["a script", "{{Front}}<script>alert(1)</script>"],
    ["LaTeX", "[latex]{{Front}}[/latex]"],
    ["inline maths", "[$]{{Front}}[/$]"],
    ["text to speech", "{{tts en_US:Front}}"],
  ])("keeps a card with %s as other, in the front or the back", (_, html) => {
    expect(noteKindOf(type(html))).toBe("other");
    expect(noteKindOf(type("{{Front}}", html))).toBe("other");
  });
  it("keeps a cloze type with a script as other", () => {
    expect(noteKindOf(type("{{cloze:Front}}<script></script>", "{{cloze:Front}}", { kind: "cloze" }))).toBe("other");
  });
  it("calls a cloze type cloze, and image occlusion other", () => {
    expect(noteKindOf(type("{{cloze:Front}}", "{{cloze:Front}}", { kind: "cloze" }))).toBe("cloze");
    expect(noteKindOf(type("{{cloze:Front}}", "", { kind: "cloze", source: { config: new Uint8Array(), originalStockKind: 6 } }))).toBe("other");
  });
});
