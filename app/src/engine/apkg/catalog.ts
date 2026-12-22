import type { Store } from "../store";
import { DEFAULT_ROLLOVER, type DayCounter } from "./due";
import { BrokenFile, TooOld } from "./errors";
import {
  bytesField,
  DECK_CONFIG_GATHER_PRIORITY,
  DECK_CONFIG_INSERT_ORDER,
  DECK_CONFIG_NEW_PER_DAY,
  DECK_CONFIG_SORT_ORDER,
  DECK_KIND_FILTERED,
  DECK_KIND_NORMAL,
  decodeMessage,
  NORMAL_DECK_CONFIG_ID,
  NORMAL_DECK_NEW_LIMIT,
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
  decks: { id: number; name: string; filtered: boolean; newPerDay?: number; newMixed?: boolean }[];
  noteTypes: ReadNoteType[];
  counter: DayCounter;
}

const NOTETYPE_KIND_CLOZE = 1;
const LEGACY_TYPE_CLOZE = 1;
const OLD_SCHEDULER = 1;
/** Anki's default new cards a day (`rslib/src/deckconfig/mod.rs` L44). */
const ANKI_NEW_PER_DAY = 20;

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

const count = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined);

/**
 * New cards a day of one deck, when the person chose it: the deck's own limit, or its preset's number when that
 * is not Anki's default. A file with no presets (exported without them) says 20 for every deck: not a choice.
 * See docs/research-apkg.md section 15. The number is extra, so a damaged one is left out and stops nothing.
 */
const chosenPerDay = (ownLimit: unknown, preset: unknown): { newPerDay?: number } => {
  const newPerDay = count(ownLimit) ?? (count(preset) === ANKI_NEW_PER_DAY ? undefined : count(preset));
  return newPerDay === undefined ? {} : { newPerDay };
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

/*
 * New cards in a random order (`proto/anki/deck_config.proto`): random places when they are added
 * (`NewCardInsertOrder` 1), gathered at random (`NewCardGatherPriority` 3 to 5), or sorted at random
 * (`NewCardSortOrder` 2 to 4). Anki's default is none of these, so each one is a choice of the person.
 */
const mixed = (randomInsert: boolean, gather: unknown, sort: unknown): { newMixed?: true } =>
  randomInsert || [3, 4, 5].includes(gather as number) || [2, 3, 4].includes(sort as number) ? { newMixed: true } : {};

/** `NewCardOrderSchema11` (`rslib/src/deckconfig/schema11.rs`): 0 is random. */
const LEGACY_RANDOM = 0;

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
  /** The id of the deck's preset in `col.dconf`. */
  conf?: number | string;
  newLimit?: number | null;
}

/** `col.dconf`: the deck presets by id. */
function legacyPresets(text: unknown): Record<string, { new?: { perDay?: unknown; order?: unknown }; newGatherPriority?: unknown; newSortOrder?: unknown } | undefined> {
  try {
    return JSON.parse(text as string) ?? {};
  } catch {
    return {};
  }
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
  // `*`: some files have no `dconf` column.
  const [col] = await store.all<Row>("SELECT * FROM col");
  if (!col) throw new BrokenFile("The collection has no settings row.");
  const conf = parseJson(col.conf as string, "settings") as Record<string, unknown>;
  const settings: Settings = Object.fromEntries(SETTING_KEYS.map((key) => [key, asNumber(conf?.[key])]));
  const models = Object.values(parseJson(col.models as string, "note types") as Record<string, LegacyModel>);
  const decks = Object.values(parseJson(col.decks as string, "decks") as Record<string, LegacyDeck>);

  const presets = legacyPresets(col.dconf);

  return {
    counter: counterFrom(col.crt as number, settings),
    decks: decks.map((d) => {
      const preset = presets[String(d.conf)];
      return {
        id: legacyId(d.id, "deck"),
        name: d.name,
        filtered: d.dyn === 1,
        ...chosenPerDay(d.newLimit, preset?.new?.perDay),
        ...mixed(preset?.new?.order === LEGACY_RANDOM, preset?.newGatherPriority, preset?.newSortOrder),
      };
    }),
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

/** New cards a day and their order, of each preset, by id. Empty when the table cannot be read. */
async function readPresets(store: Store): Promise<Map<number, { perDay: number; order: { newMixed?: true } }>> {
  try {
    const rows = await store.all<Row>("SELECT id, config FROM deck_config");
    return new Map(rows.map((r) => {
      const config = decodeMessage(r.config as Uint8Array);
      const order = mixed(varintField(config, DECK_CONFIG_INSERT_ORDER) === 1, varintField(config, DECK_CONFIG_GATHER_PRIORITY), varintField(config, DECK_CONFIG_SORT_ORDER));
      return [r.id as number, { perDay: varintField(config, DECK_CONFIG_NEW_PER_DAY), order }];
    }));
  } catch {
    return new Map();
  }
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

  const presets = await readPresets(store);

  return {
    counter: counterFrom(col.crt as number, settings),
    decks: decks.map((d) => {
      const kind = decodeMessage(d.kind as Uint8Array);
      const normal = bytesField(kind, DECK_KIND_NORMAL);
      const fields = normal ? decodeMessage(normal) : [];
      // The limit is `optional` in Anki's file: a missing field is no limit, a 0 is a limit of none.
      const own = fields.some((f) => f.number === NORMAL_DECK_NEW_LIMIT) ? varintField(fields, NORMAL_DECK_NEW_LIMIT) : undefined;
      const preset = normal ? presets.get(varintField(fields, NORMAL_DECK_CONFIG_ID)) : undefined;
      return {
        id: d.id as number,
        name: d.name as string,
        filtered: bytesField(kind, DECK_KIND_FILTERED) !== undefined,
        ...chosenPerDay(own, preset?.perDay),
        ...preset?.order,
      };
    }),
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
