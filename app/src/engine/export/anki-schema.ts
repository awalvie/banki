/**
 * Anki's schema 18 tables, as Anki 26.09.4 wrote them (`rslib/src/storage/schema11.sql` for `col`, `notes`,
 * `cards`, `revlog`; `upgrades/schema14_upgrade.sql` and `schema15_upgrade.sql` for the rest; schema 18 is
 * `Version::Latest`, `import_export/package/meta.rs` L38-41).
 * One change: the name columns have no `COLLATE unicase`. SQLite here does not know that collation, and
 * Anki sets it on open (research section 9). A name index is then case-sensitive in this file.
 */
export const ANKI_SCHEMA = [
  `CREATE TABLE col (id integer PRIMARY KEY, crt integer NOT NULL, mod integer NOT NULL, scm integer NOT NULL, ver integer NOT NULL,
    dty integer NOT NULL, usn integer NOT NULL, ls integer NOT NULL, conf text NOT NULL, models text NOT NULL, decks text NOT NULL,
    dconf text NOT NULL, tags text NOT NULL)`,
  `CREATE TABLE notes (id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL,
    tags text NOT NULL, flds text NOT NULL, sfld integer NOT NULL, csum integer NOT NULL, flags integer NOT NULL, data text NOT NULL)`,
  `CREATE TABLE cards (id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL, ord integer NOT NULL, mod integer NOT NULL,
    usn integer NOT NULL, type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL, ivl integer NOT NULL,
    factor integer NOT NULL, reps integer NOT NULL, lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL,
    odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL)`,
  `CREATE TABLE revlog (id integer PRIMARY KEY, cid integer NOT NULL, usn integer NOT NULL, ease integer NOT NULL, ivl integer NOT NULL,
    lastIvl integer NOT NULL, factor integer NOT NULL, time integer NOT NULL, type integer NOT NULL)`,
  `CREATE INDEX ix_notes_usn ON notes (usn)`,
  `CREATE INDEX ix_cards_usn ON cards (usn)`,
  `CREATE INDEX ix_revlog_usn ON revlog (usn)`,
  `CREATE INDEX ix_cards_nid ON cards (nid)`,
  `CREATE INDEX ix_cards_sched ON cards (did, queue, due)`,
  `CREATE INDEX ix_revlog_cid ON revlog (cid)`,
  `CREATE INDEX ix_notes_csum ON notes (csum)`,
  `CREATE TABLE deck_config (id integer PRIMARY KEY NOT NULL, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL)`,
  `CREATE TABLE config (KEY text NOT NULL PRIMARY KEY, usn integer NOT NULL, mtime_secs integer NOT NULL, val blob NOT NULL) without rowid`,
  `CREATE TABLE fields (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid`,
  `CREATE UNIQUE INDEX idx_fields_name_ntid ON fields (name, ntid)`,
  `CREATE TABLE templates (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL,
    config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid`,
  `CREATE UNIQUE INDEX idx_templates_name_ntid ON templates (name, ntid)`,
  `CREATE INDEX idx_templates_usn ON templates (usn)`,
  `CREATE TABLE notetypes (id integer NOT NULL PRIMARY KEY, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL)`,
  `CREATE UNIQUE INDEX idx_notetypes_name ON notetypes (name)`,
  `CREATE INDEX idx_notetypes_usn ON notetypes (usn)`,
  `CREATE TABLE decks (id integer PRIMARY KEY NOT NULL, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, common blob NOT NULL, kind blob NOT NULL)`,
  `CREATE UNIQUE INDEX idx_decks_name ON decks (name)`,
  `CREATE INDEX idx_notes_mid ON notes (mid)`,
  `CREATE INDEX idx_cards_odid ON cards (odid) WHERE odid != 0`,
  `CREATE TABLE tags (tag text NOT NULL PRIMARY KEY, usn integer NOT NULL, collapsed boolean NOT NULL, config blob NULL) without rowid`,
  `CREATE TABLE graves (oid integer NOT NULL, type integer NOT NULL, usn integer NOT NULL, PRIMARY KEY (oid, type)) WITHOUT ROWID`,
  `CREATE INDEX idx_graves_pending ON graves (usn)`,
];

/** The version `col.ver` holds in a file of the latest package version. */
export const SCHEMA_VERSION = 18;

/** `col.usn` style value Anki's own export writes on every row: not synced (see the fixtures). */
export const NOT_SYNCED = -1;

/** The one deck-options row (id 1, "Default"): Anki's default options, bytes as Anki 26.09.4 wrote them for a new collection. */
export const DEFAULT_DECK_CONFIG = Uint8Array.from(
  "221C0000803F0000803F0000803F0000803F0000803F0000803F0000803F481450C8015D00002040656666A63F6D9A99993F7D0000803F8001949D02880101900101980104A80101B00108C0013CAD026666663FC5026666663FE00201"
    .match(/../g)!
    .map((h) => parseInt(h, 16)),
);

/** LaTeX defaults of a stock note type, from the same file (Anki's `Notetype::default()` text). */
export const LATEX_PRE =
  "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n";
export const LATEX_POST = "\\end{document}";
