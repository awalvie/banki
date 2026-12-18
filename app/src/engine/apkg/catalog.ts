import type { Store } from "../store";
import { DEFAULT_ROLLOVER, type DayCounter } from "./due";
import { BrokenFile, TooOld } from "./errors";
import {
  bytesField,
  DECK_KIND_FILTERED,
  decodeMessage,
  NOTETYPE_CSS,
  NOTETYPE_KIND,
  NOTETYPE_ORIGINAL_STOCK_KIND,
  TEMPLATE_BACK,
  TEMPLATE_FRONT,
  textField,
  varintField,
} from "./protobuf";
import type { ReadNoteType } from "./types";
import { type Row, utf8 } from "./util";

/** Decks, note types and the clock settings: the parts that differ between the two formats. */
export interface Catalog {
  decks: { id: number; name: string; filtered: boolean }[];
  noteTypes: ReadNoteType[];
  counter: DayCounter;
}

const NOTETYPE_KIND_CLOZE = 1;
const LEGACY_TYPE_CLOZE = 1;
const OLD_SCHEDULER = 1;

/** The only settings the reader uses. */
interface Settings {
  rollover?: number;
  creationOffset?: number;
  schedVer?: number;
}
const SETTING_KEYS = ["rollover", "creationOffset", "schedVer"] as const;

const asNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const parseJson = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new BrokenFile(`The ${what} are damaged.`, { cause });
  }
};

function counterFrom(crt: number, settings: Settings): DayCounter {
  // Anki's own import turns this scheduler down and asks the user to update (research section 4).
  if (settings.schedVer === OLD_SCHEDULER) {
    throw new TooOld("This deck uses Anki's old scheduler. Update Anki, export the deck again, and import the new file.");
  }
  return {
    crt,
    // Very old files have no offset. We use this computer's offset at the creation time.
    // Not checked against Anki's source yet: confirm in rslib/src/scheduler/timing.rs.
    creationOffset: settings.creationOffset ?? new Date(crt * 1000).getTimezoneOffset(),
    rollover: settings.rollover ?? DEFAULT_ROLLOVER,
  };
}

/** The parts of Anki's old JSON that banki reads. */
interface LegacyModel {
  id: number | string;
  name: string;
  type: number;
  css: string;
  originalStockKind?: number;
  flds: { name: string; ord: number }[];
  tmpls: { name: string; ord: number; qfmt: string; afmt: string }[];
}
interface LegacyDeck {
  id: number | string;
  name: string;
  dyn: number;
}

/**
 * An id from the old JSON. Some deck makers (genanki) write it as text, such as
 * "1607392320". Anki reads both, so banki does too.
 */
const legacyId = (value: number | string, what: string): number => {
  const id = typeof value === "string" && /^-?\d+$/.test(value) ? Number(value) : value;
  if (typeof id !== "number" || !Number.isSafeInteger(id)) throw new BrokenFile(`A ${what} has a damaged id.`);
  return id;
};

/** Schema 11: decks, note types and settings are JSON in the one `col` row. */
export async function readLegacyCatalog(store: Store): Promise<Catalog> {
  const [col] = await store.all<Row>("SELECT crt, conf, models, decks FROM col");
  if (!col) throw new BrokenFile("The collection has no settings row.");
  const conf = parseJson(col.conf as string, "settings") as Record<string, unknown>;
  const settings: Settings = Object.fromEntries(SETTING_KEYS.map((key) => [key, asNumber(conf?.[key])]));
  const models = Object.values(parseJson(col.models as string, "note types") as Record<string, LegacyModel>);
  const decks = Object.values(parseJson(col.decks as string, "decks") as Record<string, LegacyDeck>);

  return {
    counter: counterFrom(col.crt as number, settings),
    decks: decks.map((d) => ({ id: legacyId(d.id, "deck"), name: d.name, filtered: d.dyn === 1 })),
    noteTypes: models.map((m) => ({
      id: legacyId(m.id, "note type"),
      name: m.name,
      kind: m.type === LEGACY_TYPE_CLOZE ? "cloze" : "normal",
      fields: [...m.flds].sort((a, b) => a.ord - b.ord).map((f) => f.name),
      templates: [...m.tmpls].sort((a, b) => a.ord - b.ord).map((t) => ({ name: t.name, front: t.qfmt, back: t.afmt })),
      css: m.css,
      source: { config: new TextEncoder().encode(JSON.stringify(m)), originalStockKind: asNumber(m.originalStockKind) ?? 0 },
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
  const config = await store.all<Row>(
    `SELECT KEY AS key, val FROM config WHERE KEY IN (${SETTING_KEYS.map(() => "?").join(", ")})`,
    [...SETTING_KEYS],
  );
  const settings: Settings = Object.fromEntries(
    config.map((r) => [r.key as string, asNumber(parseJson(utf8.decode(r.val as Uint8Array), "settings"))]),
  );

  const decks = await store.all<Row>("SELECT id, name, kind FROM decks");
  const noteTypes = await store.all<Row>("SELECT id, name, config FROM notetypes");
  const fields = await store.all<Row>("SELECT ntid, ord, name FROM fields ORDER BY ord");
  const templates = await store.all<Row>("SELECT ntid, ord, name, config FROM templates ORDER BY ord");

  return {
    counter: counterFrom(col.crt as number, settings),
    decks: decks.map((d) => ({
      id: d.id as number,
      name: d.name as string,
      filtered: bytesField(decodeMessage(d.kind as Uint8Array), DECK_KIND_FILTERED) !== undefined,
    })),
    noteTypes: noteTypes.map((t) => {
      const raw = t.config as Uint8Array;
      const config = decodeMessage(raw);
      return {
        id: t.id as number,
        name: t.name as string,
        kind: varintField(config, NOTETYPE_KIND) === NOTETYPE_KIND_CLOZE ? "cloze" : "normal",
        fields: fields.filter((f) => f.ntid === t.id).map((f) => f.name as string),
        templates: templates
          .filter((tpl) => tpl.ntid === t.id)
          .map((tpl) => {
            const tplConfig = decodeMessage(tpl.config as Uint8Array);
            return {
              name: tpl.name as string,
              front: textField(tplConfig, TEMPLATE_FRONT),
              back: textField(tplConfig, TEMPLATE_BACK),
            };
          }),
        css: textField(config, NOTETYPE_CSS),
        source: { config: raw.slice(), originalStockKind: varintField(config, NOTETYPE_ORIGINAL_STOCK_KIND) },
      };
    }),
  };
}
