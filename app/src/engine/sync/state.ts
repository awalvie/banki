/** Sync on, off, and what waits to be sent. */
import type { Statement, Store } from "../store";
import { readState } from "./local";

/** The decks here belong to another login. Sign out of it first, so that its decks never go to this one. */
export class OtherLogin extends Error {
  override name = "OtherLogin";
  constructor() {
    super("The decks here belong to another login.");
  }
}

const forget: Statement[] = [
  { sql: "UPDATE sync_state SET enabled = 0, writing = 0, server = NULL, user_id = NULL, seq = 0, first = 0, media = 0, delete_at = NULL, changes = changes + 1" },
  { sql: "DELETE FROM sync_row" },
  { sql: "DELETE FROM sync_waiting" },
  { sql: "DELETE FROM sync_media" },
];

/** A row in a deleted deck is not changed after the delete, so it does not bring the deck back. */
const before = (changed: string, gone: string) => `MIN(${changed}, COALESCE(${gone}, ${changed}))`;
const CARDS = "card JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id";
const CARD_KEY = "note.guid || '/' || card.ord";

/**
 * Starts sync for a login: everything here counts as changed, with the time it was last changed. With sync on for
 * this login already, nothing happens. Throws `OtherLogin`.
 */
export async function turnOn(store: Store, user: string, server: string): Promise<void> {
  const state = await readState(store);
  if (state.enabled) {
    if (state.user_id !== user) throw new OtherLogin();
    return;
  }
  const mark = (select: string) => ({ sql: `INSERT INTO sync_row (kind, key, guid, local_id, changed) ${select}` });
  await store.batch([
    ...forget,
    mark("SELECT 'setting', name, NULL, NULL, 0 FROM setting"),
    mark("SELECT 'deck', uid, NULL, id, COALESCE(deleted_at, created_at) FROM deck"),
    mark(`SELECT 'note', note.guid, note.guid, note.id, ${before("note.mod", `(SELECT CASE WHEN COUNT(*) = COUNT(deck.deleted_at) THEN MAX(deck.deleted_at) END FROM card JOIN deck ON deck.id = card.deck_id WHERE card.note_id = note.id)`)} FROM note`),
    mark(`SELECT 'card', ${CARD_KEY}, note.guid, card.id, ${before("card.created_at", "deck.deleted_at")} FROM ${CARDS}`),
    mark(`SELECT 'schedule', ${CARD_KEY}, note.guid, card.id, ${before("COALESCE(card.modified_at, card.last_review, card.created_at)", "deck.deleted_at")} FROM ${CARDS}`),
    mark(`SELECT 'review', ${CARD_KEY} || '/' || review.reviewed_at || '/' || review.kind, note.guid, review.id, ${before("review.reviewed_at", "deck.deleted_at")}
      FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id JOIN deck ON deck.id = card.deck_id WHERE true
      ON CONFLICT (kind, key) DO UPDATE SET local_id = excluded.local_id`),
    { sql: "UPDATE sync_state SET enabled = 1, user_id = ?, server = ?, first = 1, media = 1", params: [user, server] },
  ]);
}

/** Stops sync. The decks stay. */
export const turnOff = (store: Store): Promise<void> => store.batch(forget);

/** Removes every deck, card, file and choice from this device, and stops sync. For sign out. Nothing is sent. */
export const clear = (store: Store): Promise<void> =>
  store.batch([...forget, { sql: "DELETE FROM deck" }, { sql: "DELETE FROM note" }, { sql: "DELETE FROM media" }, { sql: "DELETE FROM setting" }, { sql: "DELETE FROM pending_cleanup" }]);

/** How many changes wait to be sent: rows, and files that the server does not have yet. 0 with sync off. */
export async function unsent(store: Store): Promise<number> {
  const [{ n }] = await store.all<{ n: number }>(
    `SELECT CASE WHEN (SELECT enabled FROM sync_state) THEN
       (SELECT COUNT(*) FROM sync_row WHERE dirty) + (SELECT COUNT(*) FROM media WHERE name NOT IN (SELECT name FROM sync_media))
     ELSE 0 END AS n`,
  );
  return n;
}

/** The server lost data: send everything again. */
export const sendAllAgain = (store: Store, server: string): Promise<void> =>
  store.batch([
    { sql: "UPDATE sync_row SET base = 0, dirty = 1, n = n + 1" },
    { sql: "DELETE FROM sync_waiting" },
    { sql: "DELETE FROM sync_media" },
    { sql: "UPDATE sync_state SET server = ?, seq = 0, media = 1, changes = changes + 1 WHERE enabled", params: [server] },
  ]);

/**
 * For an Undo of a deck delete: everything in the decks that come back counts as changed, just after the delete.
 * Another device can drop such a deck for good before it hears of the Undo, and those deletes are dated at the
 * delete. So the Undo wins over them, and a change that a person made later still wins over the Undo.
 * Run it before the decks are brought back. `id`: the deck that was deleted.
 */
export const keepUndeleted = (id: number): Statement[] => {
  const decks = `WITH RECURSIVE same(id) AS (SELECT id FROM deck WHERE deleted_at = (SELECT deleted_at FROM deck WHERE id = ?)),
    tree(id) AS (SELECT id FROM same UNION SELECT deck.id FROM deck JOIN tree ON deck.parent_id = tree.id),
    above(id) AS (SELECT parent_id FROM deck WHERE id IN (SELECT id FROM same) UNION SELECT deck.parent_id FROM deck JOIN above ON deck.id = above.id)`;
  const cards = "SELECT id FROM card WHERE deck_id IN (SELECT id FROM tree)";
  return [
    {
      sql: `${decks}
        UPDATE sync_row SET changed = MAX(changed, (SELECT deleted_at FROM deck WHERE id = ?) + 1), dirty = 1, n = n + 1
        WHERE NOT deleted AND (SELECT enabled FROM sync_state) AND (
          (kind = 'deck' AND (local_id IN (SELECT id FROM tree) OR local_id IN (SELECT id FROM above)))
          OR (kind = 'note' AND local_id IN (SELECT note_id FROM card WHERE deck_id IN (SELECT id FROM tree)))
          OR (kind IN ('card', 'schedule') AND local_id IN (${cards}))
          OR (kind = 'review' AND local_id IN (SELECT id FROM review WHERE card_id IN (${cards}))))`,
      params: [id, id],
    },
    { sql: "UPDATE sync_state SET changes = changes + 1" },
  ];
};
