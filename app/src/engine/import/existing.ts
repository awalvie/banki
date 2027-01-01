import type { ReadCollection } from "../apkg/types";
import type { CoverId, EmojiId } from "../engine";
import { uuid } from "../crypto";
import type { Statement, Store } from "../store";

/** What banki already holds of a file: the rows an update compares with. */
export interface Existing {
  /** The live decks, oldest first. `name` is the deck's own part, `path` the full name ("Norsk::Verb"). */
  decks: { id: number; name: string; path: string; parentId: number | null; emoji: EmojiId; cover: CoverId }[];
  notes: Map<string, { kind: string; fields: string; mod: number }>;
  cards: Map<string, ExistingCard>;
}

export interface ExistingCard {
  deckId: number;
  state: string;
  /** When its schedule last changed by a review, or by a change by hand that Anki logged. 0 for never. */
  scheduledAt: number;
  modifiedAt: number;
  /** The time of its newest review row, 0 for none. */
  latestReview: number;
}

export const cardKey = (guid: string, ord: number) => `${guid}#${ord}`;

const PER_QUERY = 500;

function* chunks(guids: string[]) {
  for (let at = 0; at < guids.length; at += PER_QUERY) {
    const chunk = guids.slice(at, at + PER_QUERY);
    yield [chunk, chunk.map(() => "?").join(", ")] as const;
  }
}

/** The stored kinds that change a schedule with no rating. The same rows as `changesSchedule` for a file. */
const BY_HAND = "'manual', 'reset', 'rescheduled', 'known'";

/** Only cards in live decks count. A card in a deleted deck is not "here": see `setAside`. */
export async function loadExisting(store: Store, col: ReadCollection): Promise<Existing> {
  const rows = await store.all<Omit<Existing["decks"][number], "path" | "parentId"> & { parent_id: number | null }>("SELECT id, name, parent_id, emoji, cover FROM live_deck ORDER BY id");
  const byId = new Map(rows.map((d) => [d.id, d]));
  const decks = rows.map((d) => ({ id: d.id, name: d.name, path: deckPath(d, byId), parentId: d.parent_id, emoji: d.emoji, cover: d.cover }));
  const existing: Existing = { decks, notes: new Map(), cards: new Map() };
  for (const [chunk, marks] of chunks(col.notes.map((n) => n.guid))) {
    for (const n of await store.all<{ guid: string; kind: string; fields: string; mod: number }>(`SELECT guid, kind, fields, mod FROM note WHERE guid IN (${marks})
      AND EXISTS (SELECT 1 FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE card.note_id = note.id)`, chunk)) {
      existing.notes.set(n.guid, n);
    }
    const cards = await store.all<{ guid: string; ord: number; deck_id: number; state: string; scheduled_at: number; modified_at: number; latest_review: number }>(
      `SELECT note.guid, card.ord, card.deck_id, card.state, COALESCE(card.modified_at, 0) AS modified_at,
         MAX(COALESCE(card.last_review, 0), COALESCE((SELECT MAX(reviewed_at) FROM review WHERE review.card_id = card.id
           AND (kind IN (${BY_HAND}) OR (rating > 0 AND kind != 'cram'))), 0)) AS scheduled_at,
         COALESCE((SELECT MAX(reviewed_at) FROM review WHERE review.card_id = card.id), 0) AS latest_review
       FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id WHERE note.guid IN (${marks})`,
      chunk,
    );
    for (const c of cards) {
      existing.cards.set(cardKey(c.guid, c.ord), { deckId: c.deck_id, state: c.state, scheduledAt: c.scheduled_at, modifiedAt: c.modified_at, latestReview: c.latest_review });
    }
  }
  return existing;
}

/**
 * The statements that make room for the file's notes when banki holds them in a deleted deck, which Undo can
 * still bring back. The deleted cards keep their text, progress and reviews, under a new guid, so the file's
 * notes come in as if the deck was gone and Undo gives both. A note with cards in live decks too keeps its
 * guid, and its deleted cards move to a copy of it. Run them first, in the import's transaction.
 */
export async function setAside(store: Store, guids: string[]): Promise<Statement[]> {
  const statements: Statement[] = [];
  for (const [chunk, marks] of chunks(guids)) {
    const found = await store.all<{ id: number; gone: string; live: number }>(
      `SELECT note.id, json_group_array(card.id) FILTER (WHERE deck.deleted_at IS NOT NULL) AS gone, COUNT(*) FILTER (WHERE deck.deleted_at IS NULL) AS live
       FROM note JOIN card ON card.note_id = note.id JOIN deck ON deck.id = card.deck_id
       WHERE note.guid IN (${marks}) GROUP BY note.id HAVING COUNT(*) FILTER (WHERE deck.deleted_at IS NOT NULL) > 0`,
      chunk,
    );
    for (const { id, gone, live } of found) {
      const guid = uuid();
      if (live === 0) statements.push({ sql: "UPDATE note SET guid = ? WHERE id = ?", params: [guid, id] });
      else {
        statements.push(
          { sql: "INSERT INTO note (guid, kind, fields, field_names, tags, mod, source) SELECT ?, kind, fields, field_names, tags, mod, source FROM note WHERE id = ?", params: [guid, id] },
          { sql: "UPDATE card SET note_id = (SELECT id FROM note WHERE guid = ?) WHERE id IN (SELECT value FROM json_each(?))", params: [guid, gone] },
        );
      }
    }
  }
  return statements;
}

/**
 * A deleted deck that shares its full name with a deck the import makes gets "(2)", or the next free number.
 * So after Undo the two are told apart, and no deck has two sub-decks with one name (an export needs that).
 * `made` are the full names of the new decks.
 */
export async function renameDeleted(store: Store, made: string[]): Promise<Statement[]> {
  const rows = await store.all<{ id: number; name: string; parent_id: number | null; deleted: number }>(
    "SELECT id, name, parent_id, deleted_at IS NOT NULL AS deleted FROM deck ORDER BY id",
  );
  const byId = new Map(rows.map((d) => [d.id, d]));
  const paths = new Set([...made, ...rows.map((d) => deckPath(d, byId))]);
  const clash = new Set(made);
  const statements: Statement[] = [];
  for (const deck of rows) {
    if (!deck.deleted) continue;
    const path = deckPath(deck, byId);
    if (!clash.has(path)) continue;
    let n = 2;
    while (paths.has(`${path} (${n})`)) n++;
    paths.add(`${path} (${n})`);
    deck.name = `${deck.name} (${n})`;
    statements.push({ sql: "UPDATE deck SET name = ? WHERE id = ?", params: [deck.name, deck.id] });
  }
  return statements;
}

/** The full name of a deck, "Norsk::Verb". */
function deckPath<D extends { id: number; name: string; parent_id: number | null }>(d: D, byId: Map<number, D>, seen = new Set<number>()): string {
  const parent = d.parent_id === null || seen.has(d.id) ? undefined : byId.get(d.parent_id);
  return parent ? `${deckPath(parent, byId, seen.add(d.id))}::${d.name}` : d.name;
}
