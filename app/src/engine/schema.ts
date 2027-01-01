import type { Store } from "./store";
import { SYNC_MIGRATION } from "./sync/schema";

/** Each item moves the database one version up. Never edit an old item: add a new one. */
export const MIGRATIONS: (string | ((store: Store) => Promise<void>))[] = [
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
  // The schedule, shared by review (#5) and import (#6). All times are UTC ms.
  // `position` orders new cards. `stability` and `difficulty` are the FSRS memory state (null until known).
  // `step` is the learning step. `suspended` keeps a card out of review ("paused"). `flags` is Anki's flag number.
  // `modified_at` is the last change to the card's progress, so a re-import can keep the newer progress.
  // `anki_id` is the card's id in Anki, kept so a second import can match it.
  `ALTER TABLE card ADD COLUMN position INTEGER;
   ALTER TABLE card ADD COLUMN stability REAL;
   ALTER TABLE card ADD COLUMN difficulty REAL;
   ALTER TABLE card ADD COLUMN reps INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE card ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE card ADD COLUMN step INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE card ADD COLUMN last_review INTEGER;
   ALTER TABLE card ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0, 1));
   ALTER TABLE card ADD COLUMN flags INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE card ADD COLUMN modified_at INTEGER;
   ALTER TABLE card ADD COLUMN anki_id INTEGER;
   CREATE INDEX card_due ON card (deck_id, state, due)`,
  // One row per answer, from banki or from Anki's review log. `rating` is 1 to 4 (Again, Hard, Good, Easy);
  // `kind` says what Anki logged ('learn', 'review', 'relearn', 'filtered', 'cram', 'manual', 'reset', 'rescheduled', 'unknown'; 'reset' and 'cram' are a manual and a filtered row with ease factor 0). 'known' is banki's own (ADR 0019).
  // `before` is the card's schedule just before this answer, as JSON, so Undo can put it back. Null for Anki rows.
  `CREATE TABLE review (
     id INTEGER PRIMARY KEY,
     card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
     reviewed_at INTEGER NOT NULL,
     rating INTEGER NOT NULL CHECK (rating BETWEEN 0 AND 4),
     kind TEXT NOT NULL,
     duration_ms INTEGER NOT NULL DEFAULT 0,
     before TEXT
   );
   CREATE INDEX review_card ON review (card_id, reviewed_at)`,
  // Images and sound, by the name the card text uses. One database holds everything (ADR 0002).
  `CREATE TABLE media (
     name TEXT PRIMARY KEY,
     bytes BLOB NOT NULL
   )`,
  // A row here means "some note went or changed, so unused media may be left". The engine checks media only then, at start, and clears the row.
  // The first row is there so a database from before this table gets one check.
  `CREATE TABLE pending_cleanup (id INTEGER PRIMARY KEY CHECK (id = 1));
   INSERT INTO pending_cleanup (id) VALUES (1);
   CREATE TRIGGER note_gone AFTER DELETE ON note BEGIN INSERT OR IGNORE INTO pending_cleanup (id) VALUES (1); END;
   CREATE TRIGGER note_changed AFTER UPDATE OF fields ON note BEGIN INSERT OR IGNORE INTO pending_cleanup (id) VALUES (1); END`,
  // A sub-deck points at its parent, and `name` is its own part only ("Verb", not "Norsk::Verb"). The cascade drops sub-decks with the parent.
  // `import_key` is set by an import on the decks it makes, so the import finds its own rows again whatever ids SQLite gave.
  // The view is made again, because it copied the old column list.
  `DROP VIEW live_deck;
   ALTER TABLE deck ADD COLUMN parent_id INTEGER REFERENCES deck (id) ON DELETE CASCADE;
   ALTER TABLE deck ADD COLUMN import_key TEXT;
   CREATE INDEX deck_parent ON deck (parent_id);
   CREATE UNIQUE INDEX deck_import_key ON deck (import_key);
   CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL`,
  // Decks imported before sub-decks have the whole name, "Norsk::Verb". Make them a tree.
  splitFlatDecks,
  // Can banki show the card? Stored, so the counts and the review queue can leave such cards out (ADR 0003, `shows.ts`).
  // 1 yes, 0 no, below 0 not worked out. The cards that are here start at -1 and are worked out at the first read.
  // Anything that changes what a note holds sets its cards back to -1. `shown_rules` says which code set the flags.
  `ALTER TABLE card ADD COLUMN shows INTEGER NOT NULL DEFAULT -1;
   CREATE INDEX card_shows_unknown ON card (id) WHERE shows < 0;
   CREATE TABLE shown_rules (id INTEGER PRIMARY KEY CHECK (id = 1), rules TEXT NOT NULL);
   CREATE TRIGGER note_reshows AFTER UPDATE OF kind, fields, field_names, tags, source ON note
   BEGIN
     UPDATE card SET shows = -1 WHERE note_id = NEW.id;
   END`,
  // Type the answer and read aloud, per deck, as JSON (`study-options.ts`). null: as the deck above (ADR 0012).
  // The view is made again, because it copied the old column list.
  `DROP VIEW live_deck;
   ALTER TABLE deck ADD COLUMN study_options TEXT;
   CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL`,
  // The choices for the whole app (`settings.ts`, ADR 0015). No row for a choice means its default.
  `CREATE TABLE setting (name TEXT PRIMARY KEY, value INTEGER NOT NULL)`,
  // The order of a deck's new cards: 0 as added, 1 mixed (ADR 0017). The view is made again, because it copied the old column list.
  `DROP VIEW live_deck;
   ALTER TABLE deck ADD COLUMN new_mixed INTEGER NOT NULL DEFAULT 0;
   CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL`,
  // Sync (ADR 0018): a uid for each deck, and the tables and triggers that note each change. The view is made again.
  SYNC_MIGRATION,
];

/**
 * A deck named "Norsk::Verb" becomes "Verb" under a deck "Norsk". A parent that is not there is made, new and empty
 * (the standard cover and limit, the time of its first sub-deck). A deck whose name has an empty part ("A::", "::B") stays as it is.
 * Deleted decks stay as they are. A database with no such deck does not change.
 */
async function splitFlatDecks(store: Store): Promise<void> {
  const decks = await store.all<{ id: number; name: string; created_at: number }>("SELECT id, name, created_at FROM live_deck ORDER BY id");
  const byPath = new Map(decks.map((d) => [d.name, d.id]));
  for (const deck of decks) {
    const parts = deck.name.split("::");
    if (parts.length < 2 || parts.some((p) => p === "")) continue;
    let parent: number | null = null;
    for (let i = 1; i < parts.length; i++) {
      const path = parts.slice(0, i).join("::");
      let id = byPath.get(path);
      if (id === undefined) {
        [{ id }] = await store.all<{ id: number }>(
          "INSERT INTO deck (name, parent_id, emoji, cover, new_per_day, created_at) VALUES (?, ?, '📚', 'sun', 10, ?) RETURNING id",
          [parts[i - 1], parent, deck.created_at],
        );
        byPath.set(path, id);
      }
      parent = id;
    }
    await store.run("UPDATE deck SET name = ?, parent_id = ? WHERE id = ?", [parts.at(-1)!, parent, deck.id]);
  }
}

export async function migrate(store: Store): Promise<void> {
  const [row] = await store.all<{ user_version: number }>("PRAGMA user_version");
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    await store.run("BEGIN");
    try {
      const step = MIGRATIONS[v];
      if (typeof step === "string") await store.run(step);
      else await step(store);
      await store.run(`PRAGMA user_version = ${v + 1}`);
      await store.run("COMMIT");
    } catch (e) {
      await store.run("ROLLBACK");
      throw e;
    }
  }
}

/** The schema version this app writes (SQLite `user_version`). A file with a higher one comes from a newer banki. */
export const SCHEMA_VERSION = MIGRATIONS.length;
