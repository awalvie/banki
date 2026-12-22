/**
 * Find and replace in the text of cards (ADR 0013). It works on the text between the marks of a stored field:
 * tags and their addresses, sounds, cloze marks and formulas stay byte for byte. Plain text, no patterns.
 */
import { decodeEntities } from "./apkg/media";
import { readSides, type SideRow } from "./sides";
import type { SqlValue, Store } from "./store";

export type Replacement = { find: string; to: string; matchCase: boolean };

/** A side that changes: its stored field before and after. */
export type SideChange = { cardId: number; side: "front" | "back"; before: string; after: string };

export type ReplacePlan = {
  /** Cards whose text changes, the other card of a two-way note too. */
  cards: number;
  /** The first changes, to show. */
  first: SideChange[];
  /** Selected sides that hold the text and that banki cannot edit. */
  locked: number;
  /** Selected sides that would have nothing left. They stay. */
  empty: number;
};

export type Replaced = { cards: number; undo(): Promise<void> };

const SHOWN = 3;

/** What is not text: comments, elements whose text is not on the card, tags, sounds, formulas, cloze marks. */
const KEPT = /(<!--[\s\S]*?-->|<(style|script|anki-mathjax)\b[\s\S]*?<\/\2\s*>|<[a-z!/?](?:"[^"]*"|'[^']*'|[^<>"'])*>?|\[sound:[^\]]*\]|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\[(\$\$?|latex)\][\s\S]*?\[\/\3\]|\{\{c[\d,]+::|\}\}|::)/gi;

/** One sign as it shows, and where it is in the field. */
type Sign = { text: string; from: number; to: number };

/** A letter with its marks, or an entity. */
const UNIT = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);|\P{M}\p{M}*|\p{M}+/giu;

/** An entity banki does not know matches nothing. */
const shownSign = (unit: string) => {
  if (unit.length === 1 || unit[0] !== "&") return unit.replace(/\u00a0/g, " ").normalize("NFC");
  const sign = /^&nbsp;$/i.test(unit) ? " " : decodeEntities(unit);
  return sign === unit ? "\u0000" : sign.replace(/\u00a0/g, " ");
};

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ {2}/g, " &nbsp;");

/** The field with each hit in its text replaced. A hit does not reach over a tag or another mark. */
export function replaceInField(field: string, { find, to, matchCase }: Replacement): string {
  const fold = (text: string) => (matchCase ? text : text.toLowerCase());
  const needle = fold(find.normalize("NFC").replace(/\u00a0/g, " "));
  if (needle === "") return field;
  const put = escape(to);

  /** The text between two kept parts, with its hits replaced. */
  const change = (text: string, atLineStart: boolean) => {
    const signs: Sign[] = [...text.matchAll(UNIT)].map((m) => ({ text: fold(shownSign(m[0])), from: m.index, to: m.index + m[0].length }));
    let all = "";
    /** For each place of `all` where a sign starts, that sign. */
    const starts = new Map<number, number>();
    signs.forEach((sign, i) => {
      starts.set(all.length, i);
      all += sign.text;
    });
    starts.set(all.length, signs.length);
    let out = "";
    let copied = 0;
    for (let at = all.indexOf(needle); at >= 0; ) {
      const first = starts.get(at);
      const end = starts.get(at + needle.length);
      // Not in the middle of a sign, such as a letter with its marks.
      if (first === undefined || end === undefined) {
        at = all.indexOf(needle, at + 1);
        continue;
      }
      const from = signs[first].from;
      out += text.slice(copied, from);
      // A space at the start of a line would not show.
      out += atLineStart && out === "" ? put.replace(/^ /, "&nbsp;") : put;
      copied = signs[end - 1].to;
      at = all.indexOf(needle, at + needle.length);
    }
    return out + text.slice(copied);
  };

  let out = "";
  let at = 0;
  let atLineStart = true;
  for (const kept of field.matchAll(KEPT)) {
    out += change(field.slice(at, kept.index), atLineStart) + kept[0];
    at = kept.index + kept[0].length;
    atLineStart = /^<\/?(br|div|p|li)\b/i.test(kept[0]);
  }
  return out + change(field.slice(at), atLineStart);
}

/** Nothing to see: no letters, and no picture or sound. */
const isEmpty = (field: string) => field.replace(/<(?!img\b)[^>]*>|&nbsp;|\s/gi, "") === "";

type Row = SideRow & { id: number; note_id: number; guid: string; mod: number };

type Note = { id: number; guid: string; mod: number; before: string; fields: string[]; after: Set<number> };

/** Reads the selected cards and works out each change. A field of a note changes once, whichever card asks. */
async function plan(store: Store, cardIds: number[], replacement: Replacement) {
  const rows = await store.all<Row>(
    `SELECT card.id, card.ord, card.note_id, note.guid, note.mod, note.kind, note.fields, note.field_names, note.tags,
       json_extract(note.source, '$.kind', '$.originalStockKind', '$.templates') AS note_type,
       (SELECT group_concat(sibling.ord) FROM card sibling WHERE sibling.note_id = card.note_id) AS ords
     FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id
     WHERE card.id IN (SELECT value FROM json_each(?)) ORDER BY card.id`,
    [JSON.stringify(cardIds)],
  );
  const notes = new Map<number, Note>();
  const changes: SideChange[] = [];
  /** Note and field, so that the other card of a note does not show the same change again. */
  const seen = new Set<string>();
  let locked = 0;
  let empty = 0;
  for (const row of rows) {
    const sides = readSides(row);
    const values: string[] = JSON.parse(row.fields);
    for (const side of ["front", "back"] as const) {
      const at = sides.edit[side] ?? sides.words?.[side] ?? null;
      if (at === null) {
        if (replaceInField(sides[side], replacement) !== sides[side]) locked++;
        continue;
      }
      const before = values[at] ?? "";
      const after = replaceInField(before, replacement).trim();
      if (after === before || seen.has(`${row.note_id}/${at}`)) continue;
      seen.add(`${row.note_id}/${at}`);
      if (isEmpty(after)) {
        empty++;
        continue;
      }
      let note = notes.get(row.note_id);
      if (!note) notes.set(row.note_id, (note = { id: row.note_id, guid: row.guid, mod: row.mod, before: row.fields, fields: values.slice(), after: new Set() }));
      note.fields[at] = after;
      note.after.add(at);
      changes.push({ cardId: row.id, side, before, after });
    }
  }
  const [{ cards }] = await store.all<{ cards: number }>("SELECT COUNT(*) AS cards FROM card WHERE note_id IN (SELECT value FROM json_each(?))", [JSON.stringify([...notes.keys()])]);
  return { notes: [...notes.values()], result: { cards, first: changes.slice(0, SHOWN), locked, empty } satisfies ReplacePlan };
}

export const previewReplace = async (store: Store, cardIds: number[], replacement: Replacement): Promise<ReplacePlan> => (await plan(store, cardIds, replacement)).result;

const WRITE = "UPDATE note SET fields = ?, mod = ? WHERE id = ? AND guid = ? AND fields = ?";

/** Writes every change in one transaction. Undo leaves a note that was edited since. */
export async function replaceText(store: Store, cardIds: number[], replacement: Replacement, now: number): Promise<Replaced> {
  const { notes, result } = await plan(store, cardIds, replacement);
  const rows = notes.map((n) => ({ ...n, now: JSON.stringify(n.fields) }));
  const write = (list: SqlValue[][]) => store.batch(list.map((params) => ({ sql: WRITE, params })));
  await write(rows.map((n) => [n.now, now, n.id, n.guid, n.before]));
  return { cards: result.cards, undo: () => write(rows.map((n) => [n.before, n.mod, n.id, n.guid, n.now])) };
}
