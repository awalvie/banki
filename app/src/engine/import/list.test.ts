import { describe, expect, it } from "vitest";
import { decodeList, parseList } from "./list";

const pairs = (text: string, hint?: Parameters<typeof parseList>[1]) => parseList(text, hint).cards.map((c) => [c.front, c.back]);

describe("parseList: the separator", () => {
  it("splits on tabs, also when the meanings hold commas", () => {
    expect(pairs("huske\tto remember, to recall\nkanskje\tmaybe, perhaps")).toEqual([["huske", "to remember, to recall"], ["kanskje", "maybe, perhaps"]]);
  });

  it("splits on semicolons, also with decimal commas", () => {
    expect(pairs("en halv;0,5\nen kvart;0,25")).toEqual([["en halv", "0,5"], ["en kvart", "0,25"]]);
  });

  it("splits on commas", () => {
    expect(pairs("huske,to remember\nkanskje,maybe")).toEqual([["huske", "to remember"], ["kanskje", "maybe"]]);
  });

  it("splits 'word - meaning' and 'word – meaning' at the first dash only", () => {
    expect(pairs("huske - to remember - to recall\nkanskje – maybe, perhaps\nnorsk-engelsk — Norwegian-English")).toEqual([
      ["huske", "to remember - to recall"],
      ["kanskje", "maybe, perhaps"],
      ["norsk-engelsk", "Norwegian-English"],
    ]);
  });

  it("does not split plain sentences at their commas", () => {
    const text = "I woke up, and it was dark.\nShe came, she saw.\nWhen you are ready, tell me!";
    expect(pairs(text)).toEqual([]);
    expect(parseList(text).skipped.map((s) => s.why)).toEqual(["no-back", "no-back", "no-back"]);
  });

  it("does not split at a comma that only some lines have", () => {
    expect(pairs("an apple\nwell, well\na pear\na plum")).toEqual([]);
  });

  it("splits a .csv file at its commas, whatever the lines look like", () => {
    expect(pairs('How are you?,"Fine, thanks."\nbare', { name: "a.csv" })).toEqual([["How are you?", "Fine, thanks."]]);
  });

  it("takes the separator found on the most lines", () => {
    expect(pairs("hund,dog\nkatt,cat; feline\nhest,horse")).toEqual([["hund", "dog"], ["katt", "cat; feline"], ["hest", "horse"]]);
  });

  it("finds no separator in a list with one column", () => {
    expect(parseList("huske\nkanskje").cards).toEqual([]);
    expect(parseList("huske\nkanskje").skipped).toEqual([{ line: 1, text: "huske", why: "no-back" }, { line: 2, text: "kanskje", why: "no-back" }]);
  });
});

describe("parseList: quotes and lines", () => {
  it("reads quoted fields with line breaks, separators and doubled quotes", () => {
    expect(pairs('"a;b";"first\nsecond"\nsay ""hi"";"he said ""hi"""')).toEqual([["a;b", "first<br>second"], ['say ""hi""', 'he said "hi"']]);
  });

  it("keeps a quote that is only part of the text", () => {
    expect(pairs('"hei" she said;hello\n5" nail;spiker\n"open;end')).toEqual([['"hei" she said', "hello"], ['5" nail', "spiker"], ['"open', "end"]]);
  });

  it("drops a BOM, reads CRLF and lone CR, and passes over empty lines", () => {
    const read = parseList("﻿a\tb\r\n\r\n\t\r\nc\td\re\tf\r\n");
    expect(read.cards.map((c) => c.front)).toEqual(["a", "c", "e"]);
    expect(read.skipped).toEqual([]);
  });

  it("counts a line with one side only, with its line number", () => {
    expect(parseList("a;b\n\nbare\n;only back\nc;d\ne;f").skipped).toEqual([
      { line: 3, text: "bare", why: "no-back" },
      { line: 4, text: ";only back", why: "no-front" },
    ]);
  });

  it("counts the lines of a quoted field", () => {
    expect(parseList('"a\nb";c\nbare\nd;e').skipped).toEqual([{ line: 3, text: "bare", why: "no-back" }]);
  });
});

describe("parseList: columns", () => {
  it("puts every column after the first on the back, one line each, and leaves out empty ones", () => {
    expect(pairs("hus\thouse\t\tet hus\t")).toEqual([["hus", "house<br>et hus"]]);
  });

  it("reads a first line of column names as that, and says so", () => {
    const read = parseList("Front,Back\nhus,house");
    expect(read.cards).toEqual([{ front: "hus", back: "house", tags: [] }]);
    expect(read.skipped).toEqual([{ line: 1, text: "Front,Back", why: "header" }]);
  });

  it("keeps a first line that only looks a bit like column names", () => {
    expect(pairs("word;ord\nhus;house")).toHaveLength(2);
    expect(pairs("back;rygg\nhus;house")).toHaveLength(2);
  });

  it("keeps a single line of column names, which is then a card", () => {
    expect(pairs("word;meaning")).toEqual([["word", "meaning"]]);
  });
});

describe("parseList: text is text", () => {
  it("escapes markup the way the editor does", () => {
    expect(pairs('<b>bold</b>\ta  &  b')).toEqual([["&lt;b&gt;bold&lt;/b&gt;", "a &nbsp;&amp; &nbsp;b"]]);
  });
});

describe("parseList: an Anki text export", () => {
  it("reads the separator and html lines", () => {
    const read = parseList('#separator:tab\n#html:true\nhus\t<b>house</b>\n"a\tb"\t"line<br>two"');
    expect(read.cards.map((c) => [c.front, c.back])).toEqual([["hus", "<b>house</b>"], ["a\tb", "line<br>two"]]);
    expect(read.skipped).toEqual([]);
  });

  it("escapes when html is false", () => {
    expect(pairs("#separator:Semicolon\n#html:false\n<i>x</i>;y")).toEqual([["&lt;i&gt;x&lt;/i&gt;", "y"]]);
  });

  it("takes the separator as a name or a sign, and drops separators a spreadsheet added to the line", () => {
    for (const [value, sign] of [["Pipe", "|"], ["|", "|"], ["Colon", ":"], ["Space", " "], ["comma", ","], [",", ","], ["Tab;;;", "\t"]]) {
      expect(pairs(`#separator:${value}\nhus${sign}house`)).toEqual([["hus", "house"]]);
    }
  });

  it("leaves the guid, note type and deck columns off the card, and keeps tags", () => {
    const read = parseList(
      "#separator:tab\n#html:false\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\n#tags:all\n" +
        "abc\tBasic\tNorsk::Verb\tgå\tto walk\tverb a1\nabd\tBasic\tNorsk::Verb\tse\tto see\t",
    );
    expect(read.cards).toEqual([
      { front: "gå", back: "to walk", tags: ["all", "verb", "a1"] },
      { front: "se", back: "to see", tags: ["all"] },
    ]);
    expect(read).toMatchObject({ deckName: "Verb", deckCount: 1 });
  });

  it("counts several decks, and takes no name from them", () => {
    const read = parseList("#separator:tab\n#deck column:1\nA\ta\tb\nB\tc\td");
    expect(read).toMatchObject({ deckName: null, deckCount: 2 });
  });

  it("takes a deck name from #deck, and passes over the other known lines", () => {
    const read = parseList("#separator:tab\n#deck:Norsk\n#notetype:Basic\n#columns:Front\tBack\n#match scope:notetype\n#if matches:keep both\nhus\thouse");
    expect(read.cards).toHaveLength(1);
    expect(read).toMatchObject({ deckName: "Norsk", skipped: [] });
  });

  it("reads a comment in such a file as Anki does, and counts it", () => {
    const read = parseList("#separator:tab\n#html:false\nhus\thouse\n# a note\nsky\tcloud");
    expect(read.cards).toHaveLength(2);
    expect(read.skipped).toEqual([{ line: 4, text: "# a note", why: "comment" }]);
  });

  it("keeps a line that starts with # in a list with no such header", () => {
    expect(pairs("#hashtag - a tag\n#1: first - best")).toEqual([["#hashtag", "a tag"], ["#1: first", "best"]]);
  });
});

describe("decodeList", () => {
  const utf16 = (text: string, big: boolean) => {
    const bytes = [big ? 0xfe : 0xff, big ? 0xff : 0xfe];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      bytes.push(...(big ? [c >> 8, c & 255] : [c & 255, c >> 8]));
    }
    return new Uint8Array(bytes);
  };

  it("reads UTF-8, with or without a BOM", () => {
    expect(decodeList(new TextEncoder().encode("blåbær\tblueberry"))).toBe("blåbær\tblueberry");
    expect(decodeList(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
  });

  it("reads UTF-16 in both byte orders", () => {
    for (const big of [false, true]) expect(decodeList(utf16("blåbær 🫐", big))).toBe("blåbær 🫐");
  });

  it("reads an old Windows file (cp1252), as a Norwegian Excel writes it", () => {
    expect(decodeList(new Uint8Array([0x62, 0x6c, 0xe5, 0x62, 0xe6, 0x72, 0x3b, 0x96]))).toBe("blåbær;–");
  });

  it("says no to a file that is not text", () => {
    expect(decodeList(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBeNull();
    expect(decodeList(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00]))).toBeNull();
  });
});
