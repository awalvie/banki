import { zipSync } from "fflate";
import { insertRows } from "../engine/rows";
import { openFile } from "./memory-store";

export type TestCard = {
  id?: number;
  /** Anki's `type`: 0 new, 1 learning, 2 review, 3 relearning. The queue is the same. */
  type?: number;
  due?: number;
  ivl?: number;
  factor?: number;
  mod?: number;
  data?: string;
};

export type TestPackage = {
  crt?: number;
  creationOffset?: number;
  rollover?: number;
  cards: TestCard[];
  /** A note type of your own for every note, in place of Basic. `second` adds a second template and its card. */
  model?: { fields: string[]; front: string; back: string; type?: number; css?: string; more?: [front: string, back: string][]; second?: [front: string, back: string] };
  /** The field values of every note. */
  values?: string[];
  media?: Record<string, Uint8Array>;
  /** As Anki stores them, with spaces around. */
  tags?: string;
  reviews?: { id: number; card: number; ease: number; type?: number }[];
};

/** 1 September 2026, 04:00 in Oslo. */
export const CRT = Date.UTC(2026, 8, 1, 2) / 1000;

const MODEL = {
  id: 100, name: "Basic", type: 0, css: "",
  flds: [{ name: "Front", ord: 0 }, { name: "Back", ord: 1 }],
  tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Front}}", afmt: "{{Back}}" }],
};

/** An old-format Anki package with one deck "D". Card `i` has the id 5000 + i and the front "f<i>". */
export async function apkg({ crt = CRT, creationOffset = -120, rollover = 4, cards, model, values, tags = "", media = {}, reviews = [] }: TestPackage) {
  const type = model
    ? {
        ...MODEL,
        type: model.type ?? 0,
        css: model.css ?? "",
        flds: model.fields.map((name, ord) => ({ name, ord })),
        tmpls: [[model.front, model.back], ...(model.second ? [model.second] : []), ...(model.more ?? [])].map(([qfmt, afmt], ord) => ({ name: `Card ${ord + 1}`, ord, qfmt, afmt })),
      }
    : MODEL;
  const file = await openFile();
  await file.batch([
    "CREATE TABLE col (id integer primary key, crt integer, conf text, models text, decks text)",
    "CREATE TABLE notes (id integer primary key, guid text, mid integer, mod integer, tags text, flds text)",
    "CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, mod integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, odue integer, odid integer, flags integer, data text)",
    "CREATE TABLE revlog (id integer primary key, cid integer, ease integer, ivl integer, lastIvl integer, factor integer, time integer, type integer)",
  ].map((sql) => ({ sql })));
  await file.batch([
    ...insertRows("col", [{ id: 1, crt, conf: JSON.stringify({ schedVer: 2, rollover, creationOffset }), models: JSON.stringify({ 100: type }), decks: JSON.stringify({ 10: { id: 10, name: "D", dyn: 0 } }) }]),
    ...insertRows("notes", cards.map((_, i) => ({ id: i + 1, guid: `g${i}`, mid: 100, mod: 1000, tags, flds: values?.join("\x1f") ?? `f${i}\x1fb${i}` }))),
    ...insertRows("cards", type.tmpls.flatMap((_, ord) => cards.map((c, i) => ({
      id: (c.id ?? 5000 + i) + ord * 1000, nid: i + 1, did: 10, ord, mod: c.mod ?? 1000, type: c.type ?? 0, queue: c.type ?? 0, due: c.due ?? i, ivl: c.ivl ?? 0,
      factor: c.factor ?? 2500, reps: c.type ? 3 : 0, lapses: 0, odue: 0, odid: 0, flags: 0, data: c.data ?? "",
    })))),
    ...insertRows("revlog", reviews.map((r) => ({ id: r.id, cid: r.card, ease: r.ease, ivl: 1, lastIvl: 0, factor: 2500, time: 1000, type: r.type ?? 1 }))),
  ]);
  const names = Object.keys(media);
  const zip: Record<string, Uint8Array> = {
    "collection.anki21": await file.file(),
    media: new TextEncoder().encode(JSON.stringify(Object.fromEntries(names.map((name, i) => [i, name])))),
    ...Object.fromEntries(names.map((name, i) => [String(i), media[name]])),
  };
  await file.close();
  return zipSync(zip);
}
