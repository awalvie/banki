/** Writes the cards of a list (see `import/list.ts`) in one transaction, and can take them back. */
import { uuid } from "./crypto";
import type { ListCard } from "./import/list";
import type { Statement, Store } from "./store";

/** The deck a list goes in: one that is here, or a new one with this name. */
export type ListDeck = { id: number } | { name: string };

export type ListInput = { cards: ListCard[]; deck: ListDeck };

export type AddedList = {
  deckId: number;
  added: number;
  /** Cards that were in the deck already, or twice in the list. */
  skipped: number;
  /**
   * Takes back the cards this list added, and the deck it made when that is then empty. A card you have
   * rated or edited since stays: `kept` counts those.
   */
  undo(): Promise<{ kept: number }>;
};

/** What the engine lends: its store, its clock, the rules of a card and a deck, how a deck's cards show, and how it makes a deck. */
type Context = {
  store: Store;
  now: number;
  cleanText: (text: { front: string; back: string }) => { front: string; back: string };
  cleanName: (name: string) => string;
  /** The cards of a deck and its sub-decks, as they show. */
  cardsIn: (deckId: number) => Promise<{ front: string; back: string }[]>;
  newDeck: (name: string, key: string) => Statement;
  changed: () => void;
};

const sameAs = (front: string, back: string) => JSON.stringify([front, back]);

/** Sorts the cards of a list: the ones that are new to the deck, and the ones it has (or that the list has twice). */
export type ListCheck = (cards: ListCard[]) => { fresh: ListCard[]; there: ListCard[] };

export function checkList(cleanText: Context["cleanText"], inDeck: { front: string; back: string }[]): ListCheck {
  const here = inDeck.map((c) => sameAs(c.front, c.back));
  return (cards) => {
    const seen = new Set(here);
    const fresh: ListCard[] = [];
    const there: ListCard[] = [];
    for (const card of cards) {
      const clean = cleanText(card);
      const same = sameAs(clean.front, clean.back);
      (seen.has(same) ? there : fresh).push({ ...card, ...clean });
      seen.add(same);
    }
    return { fresh, there };
  };
}

export async function addList({ store, now, cleanText, cleanName, cardsIn, newDeck, changed }: Context, { cards, deck }: ListInput): Promise<AddedList> {
  const id = "id" in deck ? deck.id : null;
  if (id !== null && (await store.all("SELECT 1 FROM live_deck WHERE id = ?", [id])).length === 0) throw new Error("There is no deck with that id.");
  const name = "name" in deck ? cleanName(deck.name) : "";

  const { fresh } = checkList(cleanText, id === null ? [] : await cardsIn(id))(cards);
  const rows = fresh.map((card) => ({ guid: uuid(), fields: sameAs(card.front, card.back), tags: JSON.stringify(card.tags) }));
  const skipped = cards.length - rows.length;
  if (rows.length === 0) {
    if (id === null) throw new Error("A list needs a card.");
    return { deckId: id, added: 0, skipped, undo: async () => ({ kept: 0 }) };
  }

  /** Finds the new deck again, whatever id it got. */
  const key = uuid();
  const insert: Statement = {
    // One statement for all the cards. The trigger of `card_in` writes each note and card (see the schema).
    sql: `INSERT INTO card_in (guid, kind, fields, field_names, tags, mod, deck_id, ord, state, created_at)
      SELECT value ->> 'guid', 'basic', value ->> 'fields', '["Front","Back"]', value ->> 'tags', ?1,
        ${id === null ? "(SELECT id FROM deck WHERE import_key = ?3)" : "?3"}, 0, 'new', ?1
      FROM json_each(?2)`,
    params: [now, JSON.stringify(rows), id ?? key],
  };
  await store.batch(id === null ? [newDeck(name, key), insert] : [insert]);
  const deckId = id ?? (await store.all<{ id: number }>("SELECT id FROM deck WHERE import_key = ?", [key]))[0].id;
  changed();

  const guids = JSON.stringify(rows.map((r) => r.guid));
  const mine = "note_id IN (SELECT id FROM note WHERE guid IN (SELECT value FROM json_each(?)))";
  return {
    deckId,
    added: rows.length,
    skipped,
    async undo() {
      await store.batch([
        // `mod` moves with an edit, and a rating leaves a review row.
        {
          sql: `DELETE FROM card WHERE ${mine} AND state = 'new' AND (SELECT mod FROM note WHERE note.id = card.note_id) = ?
            AND NOT EXISTS (SELECT 1 FROM review WHERE review.card_id = card.id)`,
          params: [guids, now],
        },
        {
          sql: `DELETE FROM deck WHERE import_key = ? AND NOT EXISTS (SELECT 1 FROM card WHERE card.deck_id = deck.id)
            AND NOT EXISTS (SELECT 1 FROM deck AS child WHERE child.parent_id = deck.id)`,
          params: [key],
        },
      ]);
      const [{ kept }] = await store.all<{ kept: number }>(`SELECT COUNT(*) AS kept FROM card WHERE ${mine}`, [guids]);
      changed();
      return { kept };
    },
  };
}
