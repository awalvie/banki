import { uuid } from "./crypto";
import { insertRows, sql, type Row } from "./rows";
import { settleShows } from "./shows";
import type { SqlValue, Statement, Store } from "./store";

type Saved = Record<string, SqlValue>;

/** Every row of some cards, as they were, so Undo can write them back. */
export type SavedCards = { cards: Saved[]; notes: Saved[]; reviews: Saved[] };

const inList = (values: SqlValue[]) => ({ list: "(SELECT value FROM json_each(?))", param: JSON.stringify(values) });

/** Reads these cards with their notes and review rows. An id with no card in a live deck is left out. */
export async function saveCards(store: Store, ids: number[]): Promise<SavedCards> {
  const wanted = inList(ids);
  const cards = await store.all<Saved>(`SELECT card.* FROM card JOIN live_deck ON live_deck.id = card.deck_id WHERE card.id IN ${wanted.list} ORDER BY card.id`, [wanted.param]);
  const found = inList(cards.map((c) => c.id));
  const notes = await store.all<Saved>(`SELECT * FROM note WHERE id IN (SELECT note_id FROM card WHERE id IN ${found.list})`, [found.param]);
  const reviews = await store.all<Saved>(`SELECT * FROM review WHERE card_id IN ${found.list}`, [found.param]);
  return { cards, notes, reviews };
}

/**
 * Writes deleted cards back in one transaction and gives their ids, in the order of `saved.cards`. Since the
 * delete, a new card can have taken an id, and an import of the same file can have brought a note back. Then
 * both stay: the deleted card takes a free id and, when its place on the note is filled, a copy of the note
 * with a new guid. `also` is written in the same transaction, after the cards.
 */
export async function putCardsBack(store: Store, { cards, notes, reviews: log }: SavedCards, also: Statement[] = []): Promise<number[]> {
  const guids = inList(notes.map((n) => n.guid));
  // The notes that are here now under a saved guid, with the places their cards take.
  const here = new Map<SqlValue, Set<SqlValue>>();
  for (const row of await store.all<{ guid: string; ord: number | null }>(
    `SELECT note.guid, card.ord FROM note LEFT JOIN card ON card.note_id = note.id WHERE note.guid IN ${guids.list}`, [guids.param],
  )) {
    const ords = here.get(row.guid) ?? new Set<SqlValue>();
    here.set(row.guid, ords.add(row.ord));
  }
  const ids = async (table: "note" | "card" | "review", saved: SqlValue[]) => {
    const wanted = inList(saved);
    return new Set((await store.all<{ id: number }>(`SELECT id FROM ${table} WHERE id IN ${wanted.list}`, [wanted.param])).map((r) => r.id as SqlValue));
  };
  const usedNotes = await ids("note", notes.map((n) => n.id));
  const usedCards = await ids("card", cards.map((c) => c.id));
  const usedReviews = await ids("review", log.map((r) => r.id));
  const [{ top }] = await store.all<{ top: number }>("SELECT COALESCE(MAX(id), 0) AS top FROM card");
  let free = cards.reduce((max, c) => Math.max(max, c.id as number), top);

  const noteById = new Map(notes.map((n) => [n.id, n]));
  // The guid that the cards of each saved note go to. A note that must be written is in `noteRows`.
  const guidOf = new Map<SqlValue, SqlValue>();
  const noteRows: Row[] = [];
  const cardIds = new Map<SqlValue, number>();
  const cardRows: Row[] = cards.map((card) => {
    const note = noteById.get(card.note_id)!;
    let guid = guidOf.get(note.id);
    if (guid === undefined) {
      const taken = here.get(note.guid);
      // The note with this guid takes its cards, if it has no card in any of their places.
      const fits = taken && !cards.some((c) => c.note_id === note.id && taken.has(c.ord));
      guid = taken && !fits ? uuid() : note.guid;
      guidOf.set(note.id, guid);
      if (!fits) noteRows.push({ ...note, guid, id: usedNotes.has(note.id) ? null : note.id });
    }
    const id = usedCards.has(card.id) ? ++free : (card.id as number);
    cardIds.set(card.id, id);
    return { ...card, id, note_id: sql("(SELECT id FROM note WHERE guid = ?)", guid) };
  });
  const reviews: Row[] = log.map((r) => ({ ...r, id: usedReviews.has(r.id) ? null : r.id, card_id: cardIds.get(r.card_id)! }));
  // Rows that keep their id go first, so SQLite cannot give one of those ids to a row with none.
  const nullsLast = (rows: Row[]) => rows.sort((a, b) => Number(a.id === null) - Number(b.id === null));
  // `shows` is worked out again: the note that takes the card can be a newer one than at the delete.
  const statements: Statement[] = [...insertRows("note", nullsLast(noteRows)), ...insertRows("card", cardRows.map((c) => ({ ...c, shows: -1 }))), ...insertRows("review", nullsLast(reviews)), ...also];
  await store.batch(statements);
  await settleShows(store);
  return cards.map((c) => cardIds.get(c.id)!);
}
