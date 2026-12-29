/*
 * The tables and triggers that track changes for sync (ADR 0018). This is a migration: never edit it, add a new one.
 *
 * `sync_row` has one row for each thing that travels, by its kind and key. A local write marks it changed, in the
 * same transaction, by the triggers. The triggers do nothing with sync off and while a sync writes.
 * A deleted row keeps its `sync_row` with no local id, because SQLite gives the id of a deleted row to a new one.
 */

/** 1 when a local write must be noted. */
const ON = "(SELECT enabled AND NOT writing FROM sync_state)";
/** The device's time in UTC ms. `skew` is 0: only a test sets it, to fake a clock. */
const NOW = "(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) + (SELECT skew FROM sync_state))";
const BUMP = "UPDATE sync_state SET changes = changes + 1";

/**
 * A change of a row in a deleted deck is not a change by a person, so it must not bring the deck back: it gets no
 * later time than the delete. `gone` is SQL for that delete time, null for a live deck.
 */
const stamp = (gone: string) => `COALESCE(MIN(${NOW}, ${gone}), ${NOW})`;

/** Marks the rows that `select` gives (kind, key, guid, local id, time) as changed. It must end in a WHERE. */
const touch = (select: string) => `INSERT INTO sync_row (kind, key, guid, local_id, changed) ${select}
  ON CONFLICT (kind, key) DO UPDATE SET local_id = excluded.local_id, guid = excluded.guid, deleted = 0, dirty = 1, n = n + 1, old = NULL,
    changed = MAX(excluded.changed, changed + (excluded.changed >= ${NOW}));`;

/** Marks rows as deleted and lets go of their local ids. */
const gone = (where: string, old = "NULL") => `UPDATE sync_row SET deleted = 1, dirty = 1, n = n + 1, local_id = NULL, old = ${old},
    changed = MAX(COALESCE((SELECT delete_at FROM sync_state), ${NOW}), changed + 1)
  WHERE ${where};`;

const deckGone = (deck: string) => `(SELECT deleted_at FROM deck WHERE id = ${deck})`;
/** The aliases matter: `card` is often a column of the statement around this, and must not be hidden. */
const cardGone = (card: string) => `(SELECT d.deleted_at FROM card c JOIN deck d ON d.id = c.deck_id WHERE c.id = ${card})`;
/** A note is in a deleted deck when all its cards are. */
const noteGone = (note: string) => `(SELECT CASE WHEN COUNT(*) = COUNT(deck.deleted_at) THEN MAX(deck.deleted_at) END
    FROM card JOIN deck ON deck.id = card.deck_id WHERE card.note_id = ${note})`;

/** The key of a card and of its schedule. */
const CARD_KEY = "note.guid || '/' || card.ord";

const touchCards = (kind: "card" | "schedule", where: string) =>
  touch(`SELECT '${kind}', ${CARD_KEY}, note.guid, card.id, ${stamp(cardGone("card.id"))} FROM card JOIN note ON note.id = card.note_id WHERE ${where}`);

const touchReviews = (where: string) =>
  touch(`SELECT 'review', ${CARD_KEY} || '/' || review.reviewed_at || '/' || review.kind, note.guid, review.id, ${stamp(cardGone("card.id"))}
    FROM review JOIN card ON card.id = review.card_id JOIN note ON note.id = card.note_id WHERE ${where}`);

const reviewOld = "json_object('rating', OLD.rating, 'before', OLD.before)";

/** Deletes of the card, schedule and review marks of the cards that `cards` (SQL for ids) picks. Their rows may stay: a key changed. */
const goneCards = (cards: string) => `${gone(`kind = 'review' AND local_id IN (SELECT id FROM review WHERE card_id IN (${cards}))`,
  "(SELECT json_object('rating', rating, 'before', before) FROM review WHERE review.id = sync_row.local_id)")}
  ${gone(`kind IN ('card', 'schedule') AND local_id IN (${cards})`)}`;

const differs = (columns: string[]) => `(${columns.map((c) => `OLD.${c} IS NOT NEW.${c}`).join(" OR ")})`;

const DECK = ["name", "parent_id", "emoji", "cover", "new_per_day", "new_mixed", "created_at", "deleted_at", "study_options"];
const NOTE = ["kind", "fields", "field_names", "tags", "mod", "source"];
const CARD = ["deck_id", "position", "suspended", "flags", "created_at", "anki_id"];
const SCHEDULE = ["state", "due", "stability", "difficulty", "reps", "lapses", "step", "last_review", "modified_at"];

const trigger = (name: string, event: string, when: string, body: string) => `CREATE TRIGGER ${name} ${event}
  WHEN ${ON} AND ${when}
  BEGIN
    ${body}
    ${BUMP};
  END;`;

const touchDeck = (gone: string) => touch(`SELECT 'deck', uid, NULL, id, ${stamp(gone)} FROM deck WHERE id = NEW.id AND ${ON}`);
const touchNote = touch(`SELECT 'note', guid, guid, id, ${stamp(noteGone("NEW.id"))} FROM note WHERE id = NEW.id`);

export const SYNC_MIGRATION = `
  DROP VIEW live_deck;
  ALTER TABLE deck ADD COLUMN uid TEXT;
  UPDATE deck SET uid = lower(hex(randomblob(16)));
  CREATE UNIQUE INDEX deck_uid ON deck (uid);
  CREATE VIEW live_deck AS SELECT * FROM deck WHERE deleted_at IS NULL;

  CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    writing INTEGER NOT NULL DEFAULT 0,
    server TEXT,
    user_id TEXT,
    seq INTEGER NOT NULL DEFAULT 0,
    changes INTEGER NOT NULL DEFAULT 0,
    delete_at INTEGER,
    skew INTEGER NOT NULL DEFAULT 0,
    first INTEGER NOT NULL DEFAULT 0,
    media INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO sync_state (id) VALUES (1);
  CREATE TABLE sync_row (
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    guid TEXT,
    local_id INTEGER,
    base INTEGER NOT NULL DEFAULT 0,
    changed INTEGER NOT NULL DEFAULT 0,
    dirty INTEGER NOT NULL DEFAULT 1,
    n INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    old TEXT,
    PRIMARY KEY (kind, key)
  );
  CREATE INDEX sync_row_local ON sync_row (kind, local_id);
  CREATE INDEX sync_row_guid ON sync_row (guid);
  CREATE INDEX sync_row_dirty ON sync_row (kind) WHERE dirty;
  CREATE TABLE sync_waiting (
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    seq INTEGER NOT NULL,
    changed INTEGER NOT NULL,
    deleted INTEGER NOT NULL,
    data TEXT,
    PRIMARY KEY (kind, key)
  );
  CREATE TABLE sync_media (name TEXT PRIMARY KEY, hash TEXT NOT NULL);

  -- A batch cannot read, so a view raises for it (as card_in does). The merged write is made from what was read:
  -- it stops when a local write came in after the read.
  CREATE VIEW sync_guard AS SELECT NULL AS changes;
  CREATE TRIGGER sync_guard_insert INSTEAD OF INSERT ON sync_guard
  BEGIN
    SELECT RAISE(ABORT, 'sync: the decks changed') WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE enabled AND changes = NEW.changes);
  END;
  -- A deck that sync deletes must hold nothing: the cascade would take rows that no rule looked at.
  CREATE VIEW sync_empty AS SELECT NULL AS deck;
  CREATE TRIGGER sync_empty_insert INSTEAD OF INSERT ON sync_empty
  BEGIN
    SELECT RAISE(ABORT, 'sync: the deck is not empty') WHERE EXISTS (SELECT 1 FROM card WHERE deck_id = NEW.deck)
      OR EXISTS (SELECT 1 FROM deck WHERE parent_id = NEW.deck);
  END;

  -- Every new deck gets a uid, whatever code inserts it.
  CREATE TRIGGER sync_deck_insert AFTER INSERT ON deck
  BEGIN
    UPDATE deck SET uid = lower(hex(randomblob(16))) WHERE id = NEW.id AND uid IS NULL;
    ${touchDeck("NULL")}
    UPDATE sync_state SET changes = changes + 1 WHERE enabled AND NOT writing;
  END;
  ${trigger("sync_deck_update", `AFTER UPDATE OF ${DECK.join(", ")} ON deck`, differs(DECK),
    touchDeck("CASE WHEN OLD.deleted_at IS NOT NULL THEN NEW.deleted_at END"))}
  ${trigger("sync_deck_delete", "AFTER DELETE ON deck", "1", gone("kind = 'deck' AND local_id = OLD.id"))}

  ${trigger("sync_note_insert", "AFTER INSERT ON note", "1", touchNote)}
  ${trigger("sync_note_update", `AFTER UPDATE OF ${NOTE.join(", ")} ON note`, `OLD.guid IS NEW.guid AND ${differs(NOTE)}`, touchNote)}
  ${trigger("sync_note_guid", "AFTER UPDATE OF guid ON note", "OLD.guid IS NOT NEW.guid", `
    ${gone("kind = 'note' AND local_id = OLD.id")}
    ${goneCards("SELECT id FROM card WHERE note_id = NEW.id")}
    ${touchNote}
    ${touchCards("card", "card.note_id = NEW.id")}
    ${touchCards("schedule", "card.note_id = NEW.id")}
    ${touchReviews("card.note_id = NEW.id")}`)}
  ${trigger("sync_note_delete", "AFTER DELETE ON note", "1", gone("kind = 'note' AND local_id = OLD.id"))}

  ${trigger("sync_card_insert", "AFTER INSERT ON card", "1", `${touchCards("card", "card.id = NEW.id")} ${touchCards("schedule", "card.id = NEW.id")}`)}
  ${trigger("sync_card_update", `AFTER UPDATE OF ${CARD.join(", ")} ON card`, `OLD.note_id IS NEW.note_id AND OLD.ord IS NEW.ord AND ${differs(CARD)}`,
    touchCards("card", "card.id = NEW.id"))}
  ${trigger("sync_card_schedule", `AFTER UPDATE OF ${SCHEDULE.join(", ")} ON card`, `OLD.note_id IS NEW.note_id AND OLD.ord IS NEW.ord AND ${differs(SCHEDULE)}`,
    touchCards("schedule", "card.id = NEW.id"))}
  ${trigger("sync_card_key", "AFTER UPDATE OF note_id, ord ON card", differs(["note_id", "ord"]), `
    ${goneCards("NEW.id")}
    ${touchCards("card", "card.id = NEW.id")}
    ${touchCards("schedule", "card.id = NEW.id")}
    ${touchReviews("card.id = NEW.id")}
    UPDATE sync_row SET changed = COALESCE(MIN(changed, ${noteGone("NEW.note_id")}), changed) WHERE kind = 'note' AND local_id = NEW.note_id;`)}
  ${trigger("sync_card_delete", "AFTER DELETE ON card", "1", gone("kind IN ('card', 'schedule') AND local_id = OLD.id"))}

  ${trigger("sync_review_insert", "AFTER INSERT ON review", "1", touchReviews("review.id = NEW.id"))}
  ${trigger("sync_review_delete", "AFTER DELETE ON review", "1", gone("kind = 'review' AND local_id = OLD.id", reviewOld))}

  ${trigger("sync_setting_insert", "AFTER INSERT ON setting", "1", touch(`SELECT 'setting', NEW.name, NULL, NULL, ${NOW} WHERE true`))}
  ${trigger("sync_setting_update", "AFTER UPDATE OF value ON setting", differs(["value"]), touch(`SELECT 'setting', NEW.name, NULL, NULL, ${NOW} WHERE true`))}
  ${trigger("sync_setting_delete", "AFTER DELETE ON setting", "1", gone("kind = 'setting' AND key = OLD.name"))}

  CREATE TRIGGER sync_media_gone AFTER DELETE ON media BEGIN DELETE FROM sync_media WHERE name = OLD.name; END;
`;
