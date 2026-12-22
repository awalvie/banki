/*
 * A save of a note with one card per number: a box of a picture (ADR 0009) or a blank of a text (ADR 0016).
 */
import { putCardsBack, saveCards } from "./put-card-back";
import type { SqlValue, Statement, Store } from "./store";

export type CardContext = { store: Store; now: number; insertCard: (row: Record<string, SqlValue>) => Statement };

export type NoteRow = { note_id: number; deck_id: number; guid: string; fields: string; field_names: string; tags: string; source: string | null; mod: number };

/** The note of a card in a live deck. `deck_id` is the card's deck. */
export async function noteRow(store: Store, cardId: number): Promise<NoteRow | undefined> {
  const [row] = await store.all<NoteRow>(
    `SELECT card.note_id, card.deck_id, note.guid, note.fields, note.field_names, note.tags, note.source, note.mod
     FROM card JOIN note ON note.id = card.note_id JOIN live_deck ON live_deck.id = card.deck_id WHERE card.id = ?`,
    [cardId],
  );
  return row;
}

/**
 * Writes the fields and tags of a note and keeps its cards in step, all in one transaction, with Undo. `was` and
 * `numbers` are the card numbers before and after. A number that stays keeps its card and progress. A new number
 * gets a new card in the deck of `row`. A number that goes takes its card with it. A card that was deleted does
 * not come back. `also` is written first.
 */
export async function writeNoteCards({ store, now, insertCard }: CardContext, row: NoteRow, fields: string[], tags: string, was: number[], numbers: number[], also: Statement[] = []) {
  const cards = await store.all<{ id: number; ord: number }>("SELECT id, ord FROM card WHERE note_id = ?", [row.note_id]);
  const added = numbers.filter((n) => !was.includes(n) && !cards.some((c) => c.ord === n - 1));
  const gone = was.filter((n) => !numbers.includes(n));
  const saved = await saveCards(store, cards.filter((c) => gone.includes(c.ord + 1)).map((c) => c.id));
  const write = (values: string, tags: string, mod: number): Statement => ({ sql: "UPDATE note SET fields = ?, tags = ?, mod = ? WHERE guid = ?", params: [values, tags, mod, row.guid] });
  const drop = (ids: number[]): Statement => ({ sql: "DELETE FROM card WHERE id IN (SELECT value FROM json_each(?))", params: [JSON.stringify(ids)] });
  // New cards go in before old ones go out, so the note never has no card.
  await store.batch([
    ...also,
    write(JSON.stringify(fields), tags, now),
    ...added.map((n) => insertCard({
      guid: row.guid, kind: "other", fields: "[]", field_names: "[]", tags: "[]", mod: now, source: null,
      note_id: null, card_id: null, deck_id: row.deck_id, ord: n - 1, state: "new", due: null, created_at: now,
    })),
    drop(saved.cards.map((c) => c.id as number)),
  ]);

  return {
    added: added.length,
    removed: saved.cards.length,
    async undo() {
      // The cards that went come back first, so the note stays when the new ones go.
      await putCardsBack(store, saved, [
        write(row.fields, row.tags, row.mod),
        { sql: "DELETE FROM card WHERE note_id = (SELECT id FROM note WHERE guid = ?) AND ord IN (SELECT value FROM json_each(?))", params: [row.guid, JSON.stringify(added.map((n) => n - 1))] },
      ]);
    },
  };
}
