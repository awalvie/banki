import type { ReadCollection } from "../apkg/types";
import type { Store } from "../store";

/** What banki already holds of a file: the rows an update compares with. */
export interface Existing {
  /** Live decks by name. The first one made wins when two share a name. */
  decks: Map<string, number>;
  notes: Map<string, { kind: string; fields: string; mod: number }>;
  /** The time of each card's progress, by `cardKey`. */
  cards: Map<string, number>;
}

export const cardKey = (guid: string, ord: number) => `${guid}#${ord}`;

const PER_QUERY = 500;

export async function loadExisting(store: Store, col: ReadCollection): Promise<Existing> {
  const existing: Existing = { decks: new Map(), notes: new Map(), cards: new Map() };
  for (const { id, name } of await store.all<{ id: number; name: string }>("SELECT id, name FROM live_deck ORDER BY id DESC")) existing.decks.set(name, id);
  const guids = col.notes.map((n) => n.guid);
  for (let at = 0; at < guids.length; at += PER_QUERY) {
    const chunk = guids.slice(at, at + PER_QUERY);
    const marks = chunk.map(() => "?").join(", ");
    for (const n of await store.all<{ guid: string; kind: string; fields: string; mod: number }>(`SELECT guid, kind, fields, mod FROM note WHERE guid IN (${marks})`, chunk)) {
      existing.notes.set(n.guid, n);
    }
    // The newer of the last change and the last review: banki's own ratings set both.
    const cards = await store.all<{ guid: string; ord: number; at: number }>(
      `SELECT note.guid, card.ord, MAX(COALESCE(card.modified_at, 0), COALESCE(card.last_review, 0)) AS at
       FROM card JOIN note ON note.id = card.note_id WHERE note.guid IN (${marks})`,
      chunk,
    );
    for (const c of cards) existing.cards.set(cardKey(c.guid, c.ord), c.at);
  }
  return existing;
}
