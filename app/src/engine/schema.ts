import type { Store } from "./store";

/** Each item moves the database one version up. Never edit an old item: add a new one. */
const MIGRATIONS: string[] = [
  // Ids are banki's own integers. Anki's int64 ids (deck, note, card, review) are kept out for now.
  // The import ticket adds them as extra columns (for example `anki_id`), so a second import can match rows.
  `CREATE TABLE deck (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     emoji TEXT NOT NULL,
     cover TEXT NOT NULL CHECK (cover IN ('sun', 'mist', 'peach')),
     new_per_day INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  // A deleted deck keeps its row for an hour, so Undo can bring it back as it was. Then the engine drops the row.
  // Every table that points at a deck must use ON DELETE CASCADE, so that drop takes its rows too.
  // `live_deck` is the decks that are not deleted. A view copies the column list when it is made:
  // a later migration that adds a deck column must drop and make the view again.
  `ALTER TABLE deck ADD COLUMN deleted_at INTEGER;
   CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL`,
  // The text lives on a note (ADR 0003). A note has one or more cards; a card is one thing to review.
  // `fields`, `field_names` and `tags` are JSON arrays of strings. `source` keeps Anki's note type, templates and css.
  // `state` and `due` are the schedule. Cards start 'new' with no due date; the scheduler ticket fills them in.
  // `due` is a UTC time in ms.
  `CREATE TABLE note (
     id INTEGER PRIMARY KEY,
     guid TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK (kind IN ('basic', 'reversed', 'cloze', 'other')),
     fields TEXT NOT NULL,
     field_names TEXT NOT NULL,
     tags TEXT NOT NULL DEFAULT '[]',
     mod INTEGER NOT NULL,
     source TEXT
   )`,
  `CREATE TABLE card (
     id INTEGER PRIMARY KEY,
     deck_id INTEGER NOT NULL REFERENCES deck (id) ON DELETE CASCADE,
     note_id INTEGER NOT NULL REFERENCES note (id) ON DELETE CASCADE,
     ord INTEGER NOT NULL,
     state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'learning', 'review', 'relearning')),
     due INTEGER,
     created_at INTEGER NOT NULL,
     UNIQUE (note_id, ord)
   )`,
  `CREATE INDEX card_deck ON card (deck_id, id)`,
  // A note with no card left goes away. This also covers a deck that is dropped for good.
  `CREATE TRIGGER card_orphan AFTER DELETE ON card
   BEGIN
     DELETE FROM note WHERE id = OLD.note_id AND NOT EXISTS (SELECT 1 FROM card WHERE note_id = OLD.note_id);
   END`,
  // Add and Undo write a note and a card. One INSERT into this view does both, so a failure leaves nothing behind.
  // `note_id` and `card_id` are null for a new card. Undo gives the old ids. A deck that is deleted takes no cards.
  `CREATE VIEW card_in AS
     SELECT NULL AS guid, NULL AS kind, NULL AS fields, NULL AS field_names, NULL AS tags, NULL AS mod, NULL AS source,
            NULL AS note_id, NULL AS card_id, NULL AS deck_id, NULL AS ord, NULL AS state, NULL AS due, NULL AS created_at`,
  `CREATE TRIGGER card_in_insert INSTEAD OF INSERT ON card_in
   BEGIN
     SELECT RAISE(ABORT, 'There is no deck with that id.') WHERE NOT EXISTS (SELECT 1 FROM live_deck WHERE id = NEW.deck_id);
     INSERT OR IGNORE INTO note (id, guid, kind, fields, field_names, tags, mod, source)
       VALUES (NEW.note_id, NEW.guid, NEW.kind, NEW.fields, NEW.field_names, NEW.tags, NEW.mod, NEW.source);
     INSERT INTO card (id, deck_id, note_id, ord, state, due, created_at)
       VALUES (NEW.card_id, NEW.deck_id, (SELECT id FROM note WHERE guid = NEW.guid), NEW.ord, NEW.state, NEW.due, NEW.created_at);
   END`,
];

export async function migrate(store: Store): Promise<void> {
  const [row] = await store.all<{ user_version: number }>("PRAGMA user_version");
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    await store.run("BEGIN");
    try {
      await store.run(MIGRATIONS[v]);
      await store.run(`PRAGMA user_version = ${v + 1}`);
      await store.run("COMMIT");
    } catch (e) {
      await store.run("ROLLBACK");
      throw e;
    }
  }
}
