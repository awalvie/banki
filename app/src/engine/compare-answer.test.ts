import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apkg } from "../test/apkg";
import { testApp } from "../test/app";
import { memoryStore } from "../test/memory-store";
import { MIGRATIONS } from "./schema";
import { answerToType, compareAnswer, showsAnswer, speechText, textLines } from "./compare-answer";
import type { StudyOptions } from "./study-options";

const marked = (letters: { text: string; ok: boolean }[]) => letters.map((l) => (l.ok ? l.text : `[${l.text}]`)).join("");
const compare = (expected: string, typed: string, nc = false) => {
  const result = compareAnswer(expected, typed, { nc })!;
  return [result.right, marked(result.typed), marked(result.expected)];
};

describe("compareAnswer", () => {
  it("forgives capitals, spaces and another Unicode form", () => {
    expect(compare("å glede seg til", "  Å  GLEDE seg\u00a0til ")).toEqual([true, "Å GLEDE seg til", "å glede seg til"]);
    expect(compare("på", "pa\u030a")[0]).toBe(true);
    expect(compare("don't", "don’t")[0]).toBe(true);
  });

  it("compares letter by letter where there is no Segmenter, as in the phone app's JavaScript", () => {
    const Segmenter = Intl.Segmenter;
    delete (Intl as { Segmenter?: unknown }).Segmenter;
    try {
      expect(compare("på", "pa\u030a")[0]).toBe(true);
      expect(compare("på", "pa")).toEqual([false, "p[a]", "p[å]"]);
      // A mark, a skin tone and a joined emoji stay with their letter.
      expect(compare("नमस्ते 👩‍👩‍👧 👍🏽", "नमस्ते 👩‍👩‍👧 👍")[1]).toContain("[👍]");
    } finally {
      (Intl as { Segmenter?: typeof Segmenter }).Segmenter = Segmenter;
    }
  });

  it("shows a letter mistake", () => {
    expect(compare("på", "pa")).toEqual([false, "p[a]", "p[å]"]);
    expect(compare("kanskje", "kansje")).toEqual([false, "kansje", "kans[k]je"]);
    expect(compare("huske", "huskee")).toEqual([false, "huske[e]", "huske"]);
  });

  it("makes one line of what you typed, with a hyphen for each missing letter", () => {
    const line = (expected: string, typed: string) =>
      compareAnswer(expected, typed)!.line.map((m) => (m.kind === "right" ? m.text : m.kind === "wrong" ? `[${m.text}]` : `{${m.text}}`)).join("");
    expect(line("å glede seg til", "a glede seg")).toBe("[a] glede seg{----}");
    expect(line("kanskje", "kansje")).toBe("kans{-}je");
    expect(line("huske", "huskee")).toBe("huske[e]");
    expect(line("på", "pa")).toBe("p[a]");
    expect(line("huske", "uske")).toBe("{-}uske");
    expect(line("abc", "axyc")).toBe("a[xy]c");
    expect(line("abcde", "axe")).toBe("a[x]{--}e");
    expect(line("hus", "xyz")).toBe("[xyz]");
  });

  it("counts letters as the reader sees them, not code units", () => {
    // Two code points each, with no composed form.
    expect(compare("q\u0301a", "qa")).toEqual([false, "[q]a", "[q\u0301]a"]);
    expect(compare("👨‍👩‍👧 x", "👨‍👩‍👦 x")).toEqual([false, "[👨‍👩‍👦] x", "[👨‍👩‍👧] x"]);
    expect(compare("한", "하")).toEqual([false, "[하]", "[한]"]);
  });

  it("leaves accents out for nc", () => {
    expect(compare("café", "cafe", true)[0]).toBe(true);
    expect(compare("café", "cafe")[0]).toBe(false);
  });

  it("says nothing when nothing is typed", () => {
    expect(compareAnswer("huske", "  ")).toBeNull();
  });
});

describe("textLines", () => {
  it("gives the plain words of each line", () => {
    expect(textLines('to <b>remember</b>&nbsp;it<div>[sound:a.mp3]</div><img src="x.png"><div>a &amp; b</div>')).toEqual(["to remember it", "a & b"]);
    expect(textLines("<ruby><rb>日本</rb><rt>にほん</rt></ruby>")).toEqual(["日本"]);
  });

  it("leaves maths and blanks out of speech", () => {
    expect(speechText("Area of \\(\\pi r^2\\)")).toBe("Area of");
    expect(speechText("\\(x\\)")).toBe("");
    expect(speechText('I <span class="cloze">•••</span> it')).toBe("I … it");
    expect(speechText('<img src="x.png">')).toBe("");
  });
});

describe("answerToType", () => {
  const card = (back: string) => ({ kind: "basic" as const, back });

  it("is the first line of the back, with the switch only", () => {
    expect(answerToType(card("to remember<br>an example"), true)).toEqual({ answer: "to remember", nc: false });
    expect(answerToType(card("to remember"), false)).toBeNull();
  });

  it("is nothing for a picture, a sound, maths or a card banki cannot show", () => {
    for (const back of ['<img src="x.png">', "[sound:a.mp3]", "\\(x^2\\)", "x".repeat(501)]) expect(answerToType(card(back), true)).toBeNull();
    expect(answerToType({ kind: "other", back: "x" }, true)).toBeNull();
  });
});

const NOW = Date.parse("2026-12-01T10:00:00Z");

const imported = async (model: Parameters<typeof apkg>[0]["model"], values: string[]) => {
  const { engine } = await testApp(NOW);
  await engine.importApkg(await apkg({ cards: [{}], model, values }));
  const [deck] = await engine.listDecks();
  const [card] = await engine.listCards(deck.id);
  return card;
};

describe("Anki's type box", () => {
  it("compares with its field, not the whole back", async () => {
    const card = await imported({ fields: ["Q", "A", "More"], front: "{{Q}}{{type:A}}", back: "{{FrontSide}}<hr>{{More}}<br>{{type:A}}" }, ["to remember", "<b>huske</b>", "an example"]);
    expect(answerToType(card, false)).toEqual({ answer: "huske", nc: false });
  });

  it("works with Anki's own note type, and a two-way note says which card is the other way round", async () => {
    const { engine } = await testApp(NOW);
    await engine.importApkg(new Uint8Array(readFileSync(new URL("../../tests/fixtures/apkg/reversed-and-typein.apkg", import.meta.url))));
    const [deck] = await engine.listDecks();
    const cards = await engine.listCards(deck.id);
    expect(answerToType(cards.find((c) => c.front === "to remember (type it)")!, false)?.answer).toBe("huske");
    expect(cards.filter((c) => c.mirrored).map((c) => c.front).sort()).toEqual(["difficult", "to remember"]);
  });

  it("knows when the back leaves its field out", async () => {
    const card = (back: string) => imported({ fields: ["Q", "A", "B"], front: "{{Q}}{{type:A}}", back }, ["to remember", "<b>huske</b>", "an example"]);
    expect(showsAnswer(await card("{{FrontSide}}<hr>{{type:A}}"), "huske")).toBe(true);
    expect(showsAnswer(await card("{{B}}"), "huske")).toBe(false);
  });

  it("takes nc", async () => {
    const card = await imported({ fields: ["Q", "A"], front: "{{Q}}{{type:nc:A}}", back: "{{A}}" }, ["coffee", "café"]);
    expect(answerToType(card, false)).toEqual({ answer: "café", nc: true });
  });

  it("gives no field for an empty field, also with the switch", async () => {
    const card = await imported({ fields: ["Q", "A", "B"], front: "{{Q}}{{type:A}}", back: "{{B}}" }, ["q", "", "b"]);
    expect(answerToType(card, true)).toBeNull();
  });

  it("follows the conditionals of the front", async () => {
    const card = await imported({ fields: ["Q", "A", "B"], front: "{{Q}}{{#A}}{{type:A}}{{/A}}{{^A}}{{type:B}}{{/A}}", back: "{{B}}" }, ["q", "", "b"]);
    expect(answerToType(card, false)?.answer).toBe("b");
  });

  it("takes the blanks of a cloze card, joined, and once when they are the same", async () => {
    const cloze = (text: string) => imported({ fields: ["Text"], type: 1, front: "{{cloze:Text}}{{type:cloze:Text}}", back: "{{cloze:Text}}{{type:cloze:Text}}" }, [text]);
    expect(answerToType(await cloze("{{c1::jeg}} and {{c1::du::you}}, not {{c2::han}}"), false)?.answer).toBe("jeg, du");
    expect(answerToType(await cloze("{{c1::ha}} {{c1::ha}}"), false)?.answer).toBe("ha");
  });

  it("uses the blank of a cloze card with the switch", async () => {
    const card = await imported({ fields: ["Text"], type: 1, front: "{{cloze:Text}}", back: "{{cloze:Text}}" }, ["Jeg {{c1::husker}} det"]);
    expect(answerToType(card, false)).toBeNull();
    expect(answerToType(card, true)?.answer).toBe("husker");
  });
});

const ON: StudyOptions = { typeAnswer: true, speakFront: "nb-NO", speakBack: null, speakAuto: true };

describe("study options", () => {
  const tree = async () => {
    const app = await testApp(NOW);
    const top = await app.engine.createDeck("Norsk");
    const sub = await app.engine.createDeck("Verb", top.id);
    const read = async () => {
      const [t] = await app.engine.listDecks();
      return [t, t.children[0]].map((d) => ({ study: d.study, from: d.studyFrom }));
    };
    return { ...app, top, sub, read };
  };

  it("at first only play sound", async () => {
    const { read } = await tree();
    expect((await read())[1]).toEqual({ study: { typeAnswer: false, speakFront: null, speakBack: null, speakAuto: true }, from: null });
  });

  it("go to sub-decks that have none of their own", async () => {
    const { engine, top, sub, read } = await tree();
    await engine.setStudyOptions(top.id, ON);
    expect((await read())[1]).toEqual({ study: ON, from: top.id });
    const own = { ...ON, typeAnswer: false };
    await engine.setStudyOptions(sub.id, own);
    expect((await read())[1]).toEqual({ study: own, from: sub.id });
    // The same as above again: the sub-deck follows the deck above.
    await engine.setStudyOptions(sub.id, ON);
    expect((await read())[1]).toEqual({ study: ON, from: top.id });
  });

  it("stay through backup and restore", async () => {
    const { engine, top } = await tree();
    await engine.setStudyOptions(top.id, ON);
    const backup = await engine.backup();
    const other = await testApp(NOW);
    await other.engine.restore(backup);
    expect((await other.engine.listDecks())[0].study).toEqual(ON);
  });

  it("are off after a restore of a backup from before them", async () => {
    const old = await memoryStore();
    const before = MIGRATIONS.findIndex((step) => typeof step === "string" && step.includes("study_options"));
    for (const step of MIGRATIONS.slice(0, before)) if (typeof step === "string") await old.run(step);
    await old.run(`PRAGMA user_version = ${before}`);
    await old.run("INSERT INTO deck (name, emoji, cover, new_per_day, created_at) VALUES ('Norsk', '📚', 'sun', 10, 1)");
    await old.run("PRAGMA application_id = 1650552427");
    const app = await testApp(NOW);
    await app.engine.restore(await old.file());
    expect(await app.engine.listDecks()).toMatchObject([{ name: "Norsk", studyFrom: null }]);
  });
});
