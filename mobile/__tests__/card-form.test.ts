import type { Card } from "../../app/src/engine";
import { formState, openedPictures, openSides, openTexts } from "../src/card-form";
import { plainText, previewText } from "../src/card-text";

const card = (front: string | null, back: string | null) => ({ editable: { front, back } }) as Card;

it("opens plain fields as text, with entities as their letters", () => {
  const opened = openSides(card("&aring; bo&nbsp;her", "live<br>here &amp; there"));
  expect(openTexts(opened)).toEqual({ front: "å bo\u00a0her", back: "live\nhere & there" });
});

it("writes only the field you changed", () => {
  const opened = openSides(card("huske", "to remember"));
  const same = formState(opened, openTexts(opened), false);
  expect(same.dirty).toBe(false);
  expect(same.write()).toEqual({});
  const state = formState(opened, { front: "huske", back: "a < b\nnext" }, false);
  expect(state.dirty).toBe(true);
  expect(state.write()).toEqual({ back: "a &lt; b<br>next" });
});

it("needs both fields on a new card, and a changed field on an old one", () => {
  const blank = openSides();
  expect(formState(blank, openTexts(blank), true).empty).toEqual({ front: true, back: true });
  const old = openSides(card("huske", ""));
  expect(formState(old, openTexts(old), false).empty).toEqual({ front: false, back: false });
  expect(formState(old, { front: " ", back: "" }, false).empty).toEqual({ front: true, back: false });
});

it("leaves a read-only side alone", () => {
  const opened = openSides(card(null, "maybe"));
  expect(opened.front).toBeNull();
  expect(formState(opened, { front: "", back: "no" }, false).write()).toEqual({ back: "no" });
});

// A picture must not be lost when the text beside it changes.
it("keeps a picture of the field when you change its text", () => {
  const opened = openSides(card('<img src="b.png"><br>huske<br><img src="a.png">', '<img src="c.png">'));
  expect(openTexts(opened)).toEqual({ front: "huske", back: "" });
  expect(openedPictures(opened).front.map((p) => p.tag)).toEqual(['<img src="b.png">', '<img src="a.png">']);
  expect(formState(opened, openTexts(opened), false).write()).toEqual({});
  const state = formState(opened, { front: "kanskje", back: "maybe" }, false);
  expect(state.write()).toEqual({ front: '<img src="b.png"><br>kanskje<br><img src="a.png">', back: 'maybe<br><img src="c.png">' });
  // A picture is enough for a side: its text may go.
  expect(formState(opened, { front: "", back: "" }, false).empty).toEqual({ front: false, back: false });
});

it("writes a field whose pictures changed, and only that one", () => {
  const opened = openSides(card('huske<br><img src="a.png">', "to remember"));
  const pictures = openedPictures(opened);
  const without = formState(opened, openTexts(opened), false, { ...pictures, front: [] });
  expect(without.dirty).toBe(true);
  expect(without.write()).toEqual({ front: "huske" });
  const added = formState(opened, openTexts(opened), false, { ...pictures, back: [{ tag: '<img src="b.png">', before: false }] });
  expect(added.write()).toEqual({ back: 'to remember<br><img src="b.png">' });
});

it("takes a picture as enough for a side of a new card", () => {
  const blank = openSides();
  const state = formState(blank, { front: "", back: "house" }, true, { front: [{ tag: '<img src="a.png">', before: false }], back: [] });
  expect(state.empty).toEqual({ front: false, back: false });
  expect(state.write()).toEqual({ front: '<img src="a.png">', back: "house" });
});

it.each([
  ["<div>one</div><div>two</div>", "one two"],
  ["a &lt;b&gt; &amp; c&nbsp;d", "a <b> & c d"],
  ["x<style>.a{}</style><!-- note -->y", "xy"],
  ['<img alt="a > b" src="a.png">word [sound:a.mp3]', "word"],
  ["<b>bo</b>r", "bor"],
  ['<img src="a.png">', "Picture"],
])("previews %s", (html, text) => {
  expect(previewText(html, 80)).toBe(text);
});

it("cuts a long preview and keeps lines for the read-only sheet", () => {
  expect(previewText("abcdefghij", 5)).toBe("abcd…");
  expect(plainText("<p>one</p><p>two<br>three</p>")).toBe("one\ntwo\nthree");
});
