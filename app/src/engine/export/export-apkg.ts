import { sha1 } from "../crypto";
import { dayStartHour, toStudyTime } from "../day";
import { loadSettings } from "../settings";
import { zipSync } from "fflate";
import { fieldAddresses, mediaKeptBy, mediaKeptByFields } from "../apkg/media";
import { insertRows, type Row } from "../rows";
import type { FileStore, Store } from "../store";
import { ANKI_SCHEMA, DEFAULT_DECK_CONFIG, NOT_SYNCED, SCHEMA_VERSION } from "./anki-schema";
import { decodeKeptNoteType, noteTypeTexts, type KeptNoteType } from "../kept-note-type";
import { DECK_COMMON, DECK_KIND, fieldConfig, fieldTags, noteTypeConfig, stockNoteType, templateConfig } from "./note-types";
import { bytesField, message, textField, uintField } from "./protobuf-write";
import { zstdStore } from "./zstd-store";

/** The deck to export is not here (never made, or deleted). */
export class DeckNotFound extends Error {
  override name = "DeckNotFound";
  constructor() {
    super("This deck is gone. Nothing was exported.");
  }
}

/** Makes the package of a deck and its sub-decks. In the browser it runs in the store's Web Worker. */
export type Exporter = (deckId: number) => Promise<Uint8Array>;

type Context = {
  store: Store;
  /** Opens a SQLite file in memory; with no file, an empty database. */
  openFile: (file?: Uint8Array) => Promise<FileStore>;
  clock: { now(): number };
};

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Anki ids are made of time. This keeps banki's small ids clear of Anki's "Default" deck (id 1). The file has no Default deck row: Anki makes it when it is missing. */
const ID_BASE = 1_000_000_000_000;
/** `Card.ease_factor` for a card with no SM-2 history: the default initial ease of 2.5 in permille (`scheduler/answering/mod.rs` L96, deck options `initial_ease`). */
const START_EASE = 2500;
/** `proto/anki/import_export.proto` `PackageMetadata.Version.VERSION_LATEST`. */
const PACKAGE_VERSION_LATEST = 3;

/** `CardType` and `CardQueue` (`rslib/src/card/mod.rs` L42-68). */
const TYPE = { new: 0, learning: 1, review: 2, relearning: 3 } as const;
const QUEUE = { new: 0, learn: 1, review: 2, suspended: -1 } as const;
/** `RevlogReviewKind` (`rslib/src/revlog/mod.rs` L65-80). The reverse of the reader's list in `apkg/collection.ts`. */
const REVIEW_KIND: Record<string, number> = { learn: 0, review: 1, relearn: 2, filtered: 3, cram: 3, manual: 4, known: 4, reset: 4, rescheduled: 5, unknown: 1 };
/** Anki marks a reset and a cram review with ease factor 0 (`rslib/src/revlog/mod.rs` L101-129). A set-due row and a rescheduling row have the card's factor. The old kind `manual` (from before banki kept the difference) is a set-due row. */
const FACTOR_KINDS = new Set(["manual", "known", "filtered", "rescheduled"]);

type DeckRow = { id: number; path: string };
type CardRow = {
  id: number; deck_id: number; note_id: number; ord: number; state: keyof typeof TYPE; due: number | null; created_at: number; position: number | null;
  stability: number | null; difficulty: number | null; reps: number; lapses: number; last_review: number | null; suspended: number; flags: number;
  modified_at: number | null; anki_id: number | null;
};
type NoteRow = { id: number; guid: string; kind: string; fields: string; field_names: string; tags: string; mod: number; source: string | null };
type ReviewRow = { card_id: number; reviewed_at: number; rating: number; kind: string; duration_ms: number };

/** The kept note type of a note, or a plain one for a note banki made. Each distinct source is parsed once. */
function noteTypeReader() {
  const parsed = new Map<string, KeptNoteType>();
  return (note: NoteRow): KeptNoteType => {
    if (!note.source) return stockNoteType(JSON.parse(note.field_names), note.kind === "reversed");
    let type = parsed.get(note.source);
    if (!type) parsed.set(note.source, (type = decodeKeptNoteType(note.source)));
    return type;
  };
}

/**
 * Anki wants note type names to be different. When one is taken, Anki adds "+" until it is free
 * (`rslib/src/notetype/mod.rs` L721-735, `ensure_notetype_name_unique`). Imported "Basic" and the plain
 * "Basic" of banki's own cards can meet, and so can two imported types with one name.
 */
function uniqueNames(types: KeptNoteType[]): KeptNoteType[] {
  const taken = new Set<string>();
  return types.map((t) => {
    let name = t.name;
    while (taken.has(name.toLowerCase())) name += "+";
    taken.add(name.toLowerCase());
    return { ...t, name };
  });
}


/** An id that is not used yet: the wanted one, or the next free number. Anki's ids are time in ms, so a clash moves by 1 ms. */
const freeId = (used: Set<number>, wanted: number) => {
  while (used.has(wanted)) wanted++;
  used.add(wanted);
  return wanted;
};

/**
 * Writes a deck and its sub-decks as an Anki package of the latest version (`meta` 3, `collection.anki21b`,
 * zstd, protobuf media list), the one Anki writes unless "Support older Anki versions" is on. It is the
 * mirror of `readApkg`. Throws `DeckNotFound`.
 */
export function makeExporter({ store, openFile, clock }: Context): Exporter {
  return async (deckId) => {
    // Also sets the hour a day starts, which the day numbers below need: this can run in a worker.
    await loadSettings(store);
    const now = clock.now();
    const decks = await store.all<DeckRow>(
      `WITH RECURSIVE tree(id, path) AS (
         SELECT id, name FROM live_deck WHERE id = ?
         UNION ALL SELECT d.id, tree.path || char(31) || d.name FROM live_deck d JOIN tree ON d.parent_id = tree.id
       ) SELECT id, path FROM tree ORDER BY path`,
      [deckId],
    );
    if (decks.length === 0) throw new DeckNotFound();
    const inTree = `deck_id IN (SELECT value FROM json_each(?))`;
    const treeIds = JSON.stringify(decks.map((d) => d.id));
    const cards = await store.all<CardRow>(`SELECT * FROM card WHERE ${inTree} ORDER BY id`, [treeIds]);
    const notes = await store.all<NoteRow>(`SELECT * FROM note WHERE id IN (SELECT note_id FROM card WHERE ${inTree}) ORDER BY id`, [treeIds]);
    const reviews = await store.all<ReviewRow & { id: number }>(
      `SELECT review.* FROM review JOIN card ON card.id = review.card_id WHERE card.${inTree} ORDER BY review.reviewed_at, review.id`,
      [treeIds],
    );

    // The day clock. Review days count from `crt`. It is set to the rollover hour of the day before the oldest date the cards need,
    // so no day number is negative (`days_elapsed` is at least 0, `rslib/src/scheduler/timing.rs` L69-81).
    const creationOffset = new Date(now).getTimezoneOffset();
    // The study day of a moment, by the clock of that moment (`day.ts`). So summer time needs no slack.
    const localDay = (ms: number) => Math.floor(toStudyTime(ms) / DAY);
    const dates = cards.flatMap((c) => (c.state === "new" ? [] : [c.due, c.last_review].filter((t): t is number => t !== null)));
    // A loop, not `Math.min(...dates)`: a spread of a big deck's dates overflows the stack.
    let oldest = now;
    for (const t of dates) if (t < oldest) oldest = t;
    const firstDay = localDay(oldest) - 1;
    const crt = (firstDay * DAY + dayStartHour() * HOUR + creationOffset * 60_000) / 1000;
    const dayNumber = (ms: number) => localDay(ms) - firstDay;

    // Note types, once each, by id.
    const types = new Map<number, KeptNoteType>();
    const typeOfNote = new Map<number, number>();
    const noteTypeOf = noteTypeReader();
    for (const note of notes) {
      const type = noteTypeOf(note);
      types.set(type.id, type);
      typeOfNote.set(note.id, type.id);
    }

    const used = new Set<number>();
    const noteIds = new Map(notes.map((n) => [n.id, ID_BASE + n.id]));
    const cardIds = new Map<number, number>();
    for (const c of cards) cardIds.set(c.id, freeId(used, c.anki_id ?? c.created_at));
    const ankiDeck = (id: number) => ID_BASE + id;
    const secs = (ms: number) => Math.floor(ms / 1000);

    const noteRows: Row[] = [];
    const media = new Set<string>();
    const addresses = new Map<KeptNoteType, string[][]>();
    for (const n of notes) {
      const fields: string[] = JSON.parse(n.fields);
      for (const f of fields) for (const name of mediaKeptBy(f)) media.add(name);
      // Also a field that a template uses as a file address.
      const type = noteTypeOf(n);
      let built = addresses.get(type);
      if (!built) addresses.set(type, (built = fieldAddresses(noteTypeTexts(type))));
      for (const name of mediaKeptByFields(built, type.fields, fields)) media.add(name);
      const tags: string[] = JSON.parse(n.tags);
      noteRows.push({
        id: noteIds.get(n.id)!, guid: n.guid, mid: typeOfNote.get(n.id)!, mod: secs(n.mod), usn: NOT_SYNCED,
        tags: tags.length ? ` ${tags.join(" ")} ` : "", flds: fields.join("\x1f"),
        // Anki works out the sort field and the checksum again when it imports a note (`apkg/import/notes.rs` L434, `Note::prepare_for_update`).
        sfld: fields[0], csum: 0, flags: 0, data: "",
      });
    }

    const cardRows: Row[] = cards.map((c, i) => {
      const isNew = c.state === "new";
      const asLearning = c.state === "learning" || c.state === "relearning";
      const reviewedAt = c.last_review ?? c.modified_at ?? c.created_at;
      // `due` by queue, `rslib/src/card/mod.rs` L53-68: new = place in the queue, learn = unix seconds, review = days since `crt`.
      const due = isNew ? (c.position ?? i) : asLearning ? secs(c.due ?? now) : dayNumber(c.due ?? now);
      // The days between the last review and the due date: the interval Anki shows. At least a day, as Anki's own review states are (`scheduled_days`).
      // A card in first learning has no interval: `scheduler/answering/learning.rs` never sets one. A relearning card has its review interval (`relearning.rs` L18).
      const interval = isNew || c.state === "learning" ? 0 : Math.max(1, dayNumber(c.due ?? now) - dayNumber(reviewedAt));
      // `data`, `rslib/src/storage/card/data.rs` L18-62: `s` and `d` (memory state) and `lrt` (last review, seconds).
      const data: Record<string, number> = {};
      if (c.stability !== null && c.difficulty !== null) Object.assign(data, { s: c.stability, d: c.difficulty });
      if (c.last_review !== null) data.lrt = secs(c.last_review);
      return {
        id: cardIds.get(c.id)!, nid: noteIds.get(c.note_id)!, did: ankiDeck(c.deck_id), ord: c.ord, mod: secs(c.modified_at ?? c.created_at), usn: NOT_SYNCED,
        type: TYPE[c.state],
        // A paused card gets queue -1 and keeps its `type` and `due` (research section 4).
        queue: c.suspended ? QUEUE.suspended : isNew ? QUEUE.new : asLearning ? QUEUE.learn : QUEUE.review,
        due, ivl: interval, factor: isNew ? 0 : START_EASE, reps: c.reps, lapses: c.lapses,
        // Steps left in learning: banki does not keep the step count of Anki's deck options, so none are left.
        left: 0, odue: 0, odid: 0, flags: c.flags, data: Object.keys(data).length ? JSON.stringify(data) : "{}",
      };
    });

    const revlogIds = new Set<number>();
    const revlogRows: Row[] = reviews.map((r) => ({
      id: freeId(revlogIds, r.reviewed_at), cid: cardIds.get(r.card_id)!, usn: NOT_SYNCED, ease: r.rating,
      // banki does not keep the interval or ease of a review row, so they are 0. Only the kinds that Anki reads the factor of get one.
      ivl: 0, lastIvl: 0, factor: FACTOR_KINDS.has(r.kind) ? START_EASE : 0, time: r.duration_ms, type: REVIEW_KIND[r.kind] ?? REVIEW_KIND.unknown,
    }));

    // Also the files that templates and CSS name, and every `_` file (see `purgeStatements`).
    for (const type of types.values()) for (const text of noteTypeTexts(type)) for (const name of mediaKeptBy(text)) media.add(name);
    const mediaFiles = await store.all<{ name: string; bytes: Uint8Array }>(
      "SELECT name, bytes FROM media WHERE name IN (SELECT value FROM json_each(?)) OR substr(name, 1, 1) = '_' ORDER BY name",
      [JSON.stringify([...media])],
    );

    const file = await openFile();
    try {
      await file.batch(ANKI_SCHEMA.map((sql) => ({ sql })));
      const mtime = secs(now);
      const config = (key: string, value: unknown) => ({ KEY: key, usn: 0, mtime_secs: mtime, val: new TextEncoder().encode(JSON.stringify(value)) });
      const typeList = uniqueNames([...types.values()]);
      await file.batch([
        ...insertRows("col", [{ id: 1, crt, mod: now, scm: now, ver: SCHEMA_VERSION, dty: 0, usn: 0, ls: 0, conf: "", models: "", decks: "", dconf: "", tags: "" }]),
        ...insertRows("config", [config("creationOffset", creationOffset), config("schedVer", 2), config("rollover", dayStartHour())]),
        ...insertRows("deck_config", [{ id: 1, name: "Default", mtime_secs: mtime, usn: 0, config: DEFAULT_DECK_CONFIG }]),
        ...insertRows("decks", [
          ...decks.map((d) => ({ id: ankiDeck(d.id), name: d.path, mtime_secs: mtime, usn: NOT_SYNCED, common: DECK_COMMON, kind: DECK_KIND })),
        ]),
        ...insertRows("notetypes", typeList.map((t) => ({ id: t.id, name: t.name, mtime_secs: mtime, usn: NOT_SYNCED, config: noteTypeConfig(t) }))),
        ...insertRows("fields", typeList.flatMap((t) => {
          const tags = fieldTags(t);
          return t.fields.map((name, ord) => ({ ntid: t.id, ord, name, config: fieldConfig(tags[ord]) }));
        })),
        ...insertRows("templates", typeList.flatMap((t) => t.templates.map((tpl, ord) => ({ ntid: t.id, ord, name: tpl.name, mtime_secs: mtime, usn: NOT_SYNCED, config: templateConfig(tpl) })))),
        ...insertRows("notes", noteRows),
        ...insertRows("cards", cardRows),
        ...insertRows("revlog", revlogRows),
      ]);
      const collection = await file.file();
      return await pack(collection, mediaFiles);
    } finally {
      await file.close();
    }
  };
}

/**
 * The zip: `meta`, the zstd collection, the zstd media list and each media file, zstd too, all "stored" in the zip
 * (`rslib/src/import_export/package/colpkg/export.rs` L139-154; media list `media.rs` and `proto/anki/import_export.proto` L115-128).
 * Entry `i` of the list is the zip file named `i`.
 */
async function pack(collection: Uint8Array, files: { name: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  const entries = await Promise.all(
    files.map(async (f) => message(bytesField(1, message(textField(1, f.name), uintField(2, f.bytes.length), bytesField(3, await sha1(f.bytes)))))),
  );
  const zip: Record<string, Uint8Array> = {
    meta: message(uintField(1, PACKAGE_VERSION_LATEST)),
    "collection.anki21b": zstdStore(collection),
    media: zstdStore(Uint8Array.from(entries.flatMap((e) => [...e]))),
  };
  files.forEach((f, i) => (zip[String(i)] = zstdStore(f.bytes)));
  return zipSync(zip, { level: 0 });
}
