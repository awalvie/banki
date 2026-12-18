import type { Store } from "../store";
import { DEFAULT_ROLLOVER, type DayCounter } from "./due";
import { BrokenFile } from "./errors";
import { bytesField, decodeMessage, textField, varintField } from "./protobuf";
import type { ReadNoteType } from "./types";

/** Decks, note types and the clock settings: the parts that differ between the two formats. */
export interface Catalog {
  decks: { id: number; name: string; filtered: boolean }[];
  noteTypes: ReadNoteType[];
  counter: DayCounter;
}

const utf8 = new TextDecoder();

const parseJson = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new BrokenFile(`The ${what} are damaged.`, { cause });
  }
};

const counterFrom = (crt: number, conf: Record<string, unknown>): DayCounter => ({
  crt,
  creationOffset: typeof conf.creationOffset === "number" ? conf.creationOffset : 0,
  rollover: typeof conf.rollover === "number" ? conf.rollover : DEFAULT_ROLLOVER,
});

/** The parts of Anki's old JSON that banki reads. */
interface LegacyModel {
  id: number;
  name: string;
  type: number;
  css: string;
  flds: { name: string; ord: number }[];
  tmpls: { name: string; ord: number; qfmt: string; afmt: string }[];
}
interface LegacyDeck {
  id: number;
  name: string;
  dyn: number;
}

type Row = Record<string, string | number | null | Uint8Array>;

/** Schema 11: decks, note types and settings are JSON in the one `col` row. */
export async function readLegacyCatalog(store: Store): Promise<Catalog> {
  const [col] = await store.all<Row>("SELECT crt, conf, models, decks FROM col");
  if (!col) throw new BrokenFile("The collection has no settings row.");
  const conf = parseJson(col.conf as string, "settings") as Record<string, unknown>;
  const models = Object.values(parseJson(col.models as string, "note types") as Record<string, LegacyModel>);
  const decks = Object.values(parseJson(col.decks as string, "decks") as Record<string, LegacyDeck>);

  return {
    counter: counterFrom(col.crt as number, conf),
    decks: decks.map((d) => ({ id: d.id, name: d.name, filtered: d.dyn === 1 })),
    noteTypes: models.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.type === 1 ? "cloze" : "normal",
      fields: [...m.flds].sort((a, b) => a.ord - b.ord).map((f) => f.name),
      templates: [...m.tmpls].sort((a, b) => a.ord - b.ord).map((t) => ({ name: t.name, front: t.qfmt, back: t.afmt })),
      css: m.css,
    })),
  };
}

/**
 * Schema 18: separate tables, with protobuf for the parts that have no plain column.
 * Name columns use the `unicase` collation, which SQLite here does not know. So the
 * queries never sort or compare on a name; they read plain rows.
 */
export async function readModernCatalog(store: Store): Promise<Catalog> {
  const [col] = await store.all<Row>("SELECT crt FROM col");
  if (!col) throw new BrokenFile("The collection has no settings row.");
  const config = await store.all<Row>("SELECT KEY AS key, val FROM config");
  const conf = Object.fromEntries(
    config.map((r) => [r.key as string, parseJson(utf8.decode(r.val as Uint8Array), "settings")]),
  );

  const decks = await store.all<Row>("SELECT id, name, kind FROM decks");
  const noteTypes = await store.all<Row>("SELECT id, name, config FROM notetypes");
  const fields = await store.all<Row>("SELECT ntid, ord, name FROM fields ORDER BY ord");
  const templates = await store.all<Row>("SELECT ntid, ord, name, config FROM templates ORDER BY ord");

  const FILTERED_KIND = 2;
  const CLOZE = 1;
  return {
    counter: counterFrom(col.crt as number, conf),
    decks: decks.map((d) => ({
      id: d.id as number,
      name: d.name as string,
      filtered: bytesField(decodeMessage(d.kind as Uint8Array), FILTERED_KIND) !== undefined,
    })),
    noteTypes: noteTypes.map((t) => {
      const config = decodeMessage(t.config as Uint8Array);
      return {
        id: t.id as number,
        name: t.name as string,
        kind: varintField(config, 1) === CLOZE ? "cloze" : "normal",
        fields: fields.filter((f) => f.ntid === t.id).map((f) => f.name as string),
        templates: templates
          .filter((tpl) => tpl.ntid === t.id)
          .map((tpl) => {
            const tplConfig = decodeMessage(tpl.config as Uint8Array);
            return {
              name: tpl.name as string,
              front: textField(tplConfig, 1),
              back: textField(tplConfig, 2),
            };
          }),
        css: textField(config, 3),
      };
    }),
  };
}
