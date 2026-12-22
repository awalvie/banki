# Research: Anki package files (.apkg, .colpkg)

Checks the "To check before the build" list in `docs/prd.md` section 5. Date: 2026-12-18.

Sources (primary only), pinned:

- **Anki source**: `ankitects/anki` at `fd8bcb46cefe` (master, 2026-12-17). Paths below are inside that repo, for example `rslib/src/...`. Base URL: `https://github.com/ankitects/anki/blob/fd8bcb46cefe2f8178b28b181c06e73e36d994ec/<path>`.
- **Anki manual**: `ankitects/anki-manual` (`docs.ankiweb.net`), files `src/exporting.md`, `src/importing/packaged-decks.md`.
- **ts-fsrs**: `open-spaced-repetition/ts-fsrs` at `23b65e8c`, package version 6.0.1.
- **Own test**: one SQLite check, marked "own test".

## Result table

| # | PRD item | Verdict | Short answer |
|---|---|---|---|
| 1 | `.apkg` = zip with SQLite + `media` map + numbered files | **True, with detail** | Also has a `meta` file. Map format depends on version. See 1. |
| 2 | New Anki writes `collection.anki21b`, zstd, new media map; old option gives old files | **True** | Zstd is on the DB, the map and each media file. See 2. |
| 3 | Fields joined by `0x1f`; audio is `[sound:file.mp3]` | **True** | Images are `<img src>`, not `[sound:]`. See 3. |
| 4 | How `cards.due` works | **Partly** (PRD guess is close) | Days are not plain calendar days. See 4. |
| 5 | FSRS stability and difficulty in `cards.data` | **True, with limits** | JSON keys `s` and `d`. Only if the user turned FSRS on. See 5. |
| 6 | What `.colpkg` is | **True, same container** | Same layout as `.apkg`, whole collection, full review log. See 6. |
| 7 | Re-import matches notes by GUID | **True** | By note GUID; cards are matched by note + template index. See 7. |
| 8 | "Include scheduling" tick in the file | **True** | No flag. Cards are new and review log is empty. See 8. |

## 1. Container layout

- The file is a zip. Entries: `meta`, the collection DB, a dummy `collection.anki2`, `media`, and media files named `0`, `1`, `2`, ...
  - Anki writes `meta` first: `rslib/src/import_export/package/colpkg/export.rs` L139. It then writes the real DB, a dummy DB (L145), then media.
  - The dummy `collection.anki2` holds one note with the text "too new" (a message for old Anki). Ignore it when a newer DB file exists. Source: `write_dummy_collection` / `add_dummy_note`, same file.
- `meta` is a protobuf with one field, `version`. Source: `proto/anki/import_export.proto` L100-113:
  - `1` = Legacy1: no `meta`, `collection.anki2` is real.
  - `2` = Legacy2: no `meta`, `collection.anki21` is real.
  - `3` = Latest: `collection.anki21b`, "Implies MediaEntry media map, and zstd compression."
- How Anki picks the version: `rslib/src/import_export/package/meta.rs` L72-100. If `meta` exists, decode it. If not, `collection.anki21` present means Legacy2, otherwise Legacy1. Note: a legacy export made by new Anki also writes `meta` (version 2) (`Meta::new_legacy`, `meta.rs` L38-41).
- File names by version: `meta.rs` L24-32 (`collection.anki2`, `collection.anki21`, `collection.anki21b`).
- **For banki**: read `meta` if present. Else use `collection.anki21` if present, else `collection.anki2`. Order of trust: `anki21b` > `anki21` > `anki2`.

## 2. Compression and media map

| Part | Legacy (v1, v2) | Latest (v3) | Source |
|---|---|---|---|
| DB | plain SQLite, deflate in zip | **zstd** of the SQLite file, zip "stored" | `meta.rs` L107 `zstd_compressed()`; `colpkg/export.rs` `write_collection` |
| `media` entry | JSON object `{"0":"cat.jpg","1":"x.mp3"}` | **zstd** of a protobuf `MediaEntries` | `meta.rs` L111 `media_list_is_hashmap()`; `media.rs` `extract_media_entries` |
| media files | raw bytes | **each file zstd-compressed** | `media.rs` `copy_and_ensure_sha1_set` (`copy_decode`) |
| zip name of media file | the number from the JSON key (gaps possible) | index in the protobuf list (0, 1, 2 ...) | `media.rs` `from_legacy` / `from_entry` |

- Protobuf for the new map: `proto/anki/import_export.proto` L115-128. `MediaEntry { string name = 1; uint32 size = 2; bytes sha1 = 3; }`. Entry `i` is stored in the zip file named `i`.
- Zip entries in the new format use method "stored" (no deflate); zstd is the only compression. Source: `colpkg/export.rs` L152-154, `zstd_copy` L215 (`Encoder::new(writer, 0)`: zstd default level).
- Media names are NFC-normalised and must be one safe path part: `rslib/src/media/files.rs` `normalize_filename` L94; `rslib/io/src/lib.rs` `filename_is_safe` L313.
- Manual confirms the option: `src/exporting.md` L61-66: "If false, a modern version of the file is created. ... media files will be compressed, but the resulting file will not be readable by older Anki clients." So new Anki makes `anki21b` unless the user ticks "Support older Anki versions". PRD text is right.

## 3. Notes: fields and media tags

- `notes.flds` is the fields joined with `\x1f`: `rslib/src/storage/note/mod.rs` L19 (`split('\x1f')`) and L23 (`join("\x1f")`).
- `notes.guid`, `notes.mid` (note type id), `notes.mod` (seconds), `notes.tags` are plain columns. Schema: `rslib/src/storage/schema11.sql`.
- Audio: `[sound:name.mp3]`. Regex: `rslib/src/text.rs` L167 `\[sound:([^]]+)\]`. Video also uses it (comment at L152). Images are normal HTML `<img src="name.jpg">` (same file, `replace_media_refs` test L676).
- Media names in fields are matched to names in the media map.

## 4. How `cards.due` is stored

From `rslib/src/card/mod.rs` L53-67 (`CardQueue`) and the field list L80-110:

| `queue` | `type` | `due` means |
|---|---|---|
| 0 New | 0 New | **Position** in the new queue (order number), not a date |
| 1 Learn | 1 Learn, 3 Relearn | **Unix timestamp in seconds** ("due is a unix timestamp") |
| 3 DayLearn | 1 or 3 | **Days** since collection creation (learn step of a day or more) |
| 2 Review | 2 Review | **Days** since collection creation ("due is days since creation date") |
| -1 suspended, -2 / -3 buried | keeps its old `type` | `due` is left as it was; use `type` to read it |
| 4 PreviewRepeat | | Unix timestamp (filtered-deck preview only) |

- Helper that tells the two kinds apart: `rslib/src/scheduler/timing.rs` L182 `is_unix_epoch_timestamp(due)` is "due > 1_000_000_000".
- Anki's own import shifts `due` by days only when `queue` is Review or DayLearn, or `type` is Review: `rslib/src/import_export/package/apkg/import/cards.rs` L180-195. It also shifts `odue` when `type` is Review.
- **What "days since creation" means.** It is not midnight of `col.crt`. Source `rslib/src/scheduler/timing.rs` L27-60 (`sched_timing_today_v2_new`): days = calendar days from the creation date to now, in the creation UTC offset, and a day starts at the **rollover hour** (default 4). Inputs:
  - `col.crt` (seconds): `rslib/src/storage/collection_timestamps.rs` L45.
  - Config `rollover` (hour, default 4 in code `unwrap_or(4)`, `scheduler/mod.rs` L120), `creationOffset` (minutes), `schedVer` (1 or 2): key names in `rslib/src/config/mod.rs` L48-73 (camelCase; `schedVer` L72). In schema 18 these are rows in the `config` table (`key`, `val` = JSON text); in schema 11 they are inside `col.conf` JSON.
  - Scheduler v1 (`schedVer` 1 or no `rollover`): plain `(now - crt) / 86400`, no rollover (`timing.rs` L160-163). Anki's own import refuses it and asks for an upgrade: `cards.rs` L92.
- Cards in a filtered deck (`odid != 0`) keep their real due in `odue`. Anki's own export code puts these cards back to the home deck: `rslib/src/import_export/gather.rs` L184-191 (`restore_cards_from_filtered_decks`). banki should read `odue` when `odid != 0`. (This last step is my reading of those fields; it is not tested.)
- **What banki does:** day `N` is a calendar date: the date of `crt` in `creationOffset`, plus `N` days. The card is due at 04:00 local time on that date, in the zone of the computer that imports. The file's `rollover` does not move the date, and no "today" of the source collection is needed.
- **Cards imported before this rule** keep their stored time: 04:00 (or the file's rollover) in the file's offset. Most are on the right day. One that is before 04:00 local can show one day early until its next rating.
- Other columns: `ivl` interval (days; for learning cards `0`), `factor` ease in permille (2500 = 250%), `reps`, `lapses`, `left` remaining steps, `flags`. Source: `schema11.sql` and the `Card` struct.

## 5. FSRS memory state and review log

- Where: `cards.data` (text, JSON). Source: `rslib/src/storage/card/data.rs` L16-66 (`CardData`):

  | key | meaning |
  |---|---|
  | `s` | stability, days |
  | `d` | difficulty, 1.0 to 10.0 (struct doc in `card/mod.rs` L113: "A number in the range 1.0-10.0") |
  | `dr` | desired retention for this card (optional) |
  | `decay` | FSRS decay (optional) |
  | `lrt` | last review time, unix seconds (optional) |
  | `pos`, `cd` | original new position; custom data (ignore) |

- Both `s` and `d` are needed to count as a memory state (`CardData::memory_state`, L88-98). Bad or missing JSON gives "none" (`from_sql`, L119).
- **Limits (the PRD item is only partly safe):**
  - Only cards that Anki has computed a state for have `s` and `d`. A user who never turned FSRS on has none. The code treats a missing state as "use old SM-2 values": test `missing_memory_state_falls_back_to_sm2`, `rslib/src/storage/sqlite.rs` L841. The on/off switch is the config bool `fsrs` (`rslib/src/config/bool.rs` L40).
  - An export without "Include scheduling" drops memory state (`schedule_as_new` sets `memory_state = None`, `rslib/src/scheduler/new.rs` L60).
  - FSRS parameters (the user's optimised weights) live in deck options (`fsrs_params_4/5/6`, `proto/anki/deck_config.proto` L132-134), which export only with the "Include deck presets" tick (manual `exporting.md` L104 lists "Include Deck Presets"). So the file may not carry them. Anki at this commit has `fsrs_params_6` as its newest set (FSRS-6); there is no params field for a newer FSRS.
- **Review log** (`revlog` table, `schema11.sql`; struct `rslib/src/revlog/mod.rs` L28-60):
  - `id` = review time in **milliseconds** (`RevlogId::new` is `TimestampMillis::now`; `as_secs` is `/1000`), `cid` card id.
  - `ease` = button 1-4 (0 = manual reschedule; in the old v1 scheduler, 3 can mean easy in learning).
  - `ivl` and `lastIvl`: positive = days, negative = seconds.
  - `factor`: ease x10 for SM-2; with FSRS "difficulty is normalized to 100-1100 range".
  - `time` = answer time in ms.
  - `type`: 0 Learning, 1 Review, 2 Relearning, 3 Filtered (cram), 4 Manual, 5 Rescheduled (L65-80).
  - Types 4 and 5 (and `ease` 0) are not real answers. Skip them when replaying.

## 6. What `.colpkg` is

- Same zip layout, same `meta`, same compression as `.apkg` (one shared writer `export_collection`, `colpkg/export.rs` L126-150). The manual says: "`.colpkg` stands for 'Anki Collection Package'. Exporting it will export your entire collection." (`exporting.md` L36-37).
- Difference is what is inside: all decks, all notes, deck options, full review log; it is for backup. Importing it **replaces** the whole collection (`exporting.md` L48-49; `colpkg/import.rs` L32 `import_colpkg`).
- Old Anki named it `collection.apkg`: the manual says so (L42-43, L74-75). An `.apkg` named `collection.apkg` is therefore a full collection.
- banki can read it with the same code as `.apkg`. It may be large, and may have no media map (`media.rs` `get_media_list_data`: "Older AnkiDroid versions wrote colpkg files without a media map").
- It has no "update" meaning: banki should treat it as a new import of everything.

## 7. Re-import matching

- Notes match by **GUID**: `rslib/src/import_export/package/apkg/import/notes.rs` L338 `note_guid_map()` and L347 `existing_guids.get(&note.guid)`.
- If the GUID exists, the note is updated only if its `mod` time is newer (default `IfNewer`): `notes.rs` L521-529 (`existing_mtime < incoming_mtime`). Options "always" and "never" exist (Anki 23.10+): manual `importing/packaged-decks.md` L33-37. Manual summary (`exporting.md` L83-84): "Anki will keep the version with the most recent modification time."
- If the note type of the existing note differs and merge is off, the note is skipped as "conflicting": `notes.rs` L416-419. Manual: `packaged-decks.md` L28-31.
- **Cards are not updated on re-import.** A card is added only if no card with the same (note id, template index) exists. Source: `apkg/import/cards.rs` L96-106, with the code comment `// TODO: could update existing card`. So a re-import never changes due dates or review state of cards that already exist. Revlog rows are added if new (`add_revlog_entry_if_unique_undoable`, L119).
- **For banki "Update it"**: notes match on `notes.guid` and take the text when the file's `mod` is newer, as Anki does. A note whose kind differs is skipped with all its cards, as Anki skips a conflicting note type (counted as "skipped").
  - Banki goes one step further on cards (PRD decision 8). A card that is here takes the file's schedule when the file's schedule is newer, and then also the file's review rows newer than banki's newest. Otherwise banki's stays.
  - The age of a schedule is the time of the last review, or of the last change by hand: a Manual row (Forget, Set due date) or a Rescheduled row in the review log. The card's `mod` does not count, because Anki also changes it when a card moves to another deck (seen in the `resched` fixtures). `mod` only decides between two cards that have no such time, when banki's card is new.
  - A card stays in the deck it is in. A deck of the file is the deck here with the same full name. If there is none (a renamed deck), it is the deck that holds most of its cards, but one deck here matches only one deck of the file. Otherwise it is a new deck. Nothing is deleted.
  - Two notes with one GUID in a file (Anki does not make this) both come in: the later one gets `<guid>~<note id>`.
- **Media with a taken name** (`apkg/import/media.rs` L85-101, L137-141; `rslib/src/media/files.rs` L219-226): same bytes, the file is not written again. Other bytes, the new file is written as `stem-<sha1>.ext` and the notes use that name. Names that start with `_` or `latex-` are skipped when the name is taken (L143-145). Banki copies this for every import, without Anki's byte-exact name truncation.
- **Keep both** has no Anki twin. Banki gives the notes new guids and names the top-level deck "<name> (2)", or the next free number.

## 8. "Include scheduling information"

- There is no flag in the file. When the box is off, the exporter:
  - leaves the review log out (`gather.rs` L53-59: `gather_revlog` only if with_scheduling),
  - resets every card to new (`reset_cards`, L170-182 and `schedule_as_new`, `new.rs` L42-63: `type = New`, `queue = New`, `ivl = 0`, `factor = 0`, `reps = 0`, `lapses = 0`, `memory_state = None`; flags set to 0),
  - removes the `marked` and `leech` tags (`remove_system_tags`, `gather.rs` L98).
  - Manual: `exporting.md` L98-101.
- How to tell in a file: Anki's own check is `SELECT 1 FROM cards WHERE queue != 0` (`apkg/import/mod.rs` L174). If no row, there is no scheduling. Also the `revlog` table is empty.
- Caveat: a deck the author never studied also looks like this. That is fine: the result is the same, all cards new.

## 9. Database schema inside the file

- Legacy files: schema 11, with decks, note types and options as **JSON** in `col.decks`, `col.models`, `col.dconf`, `col.conf` (`schema11.sql`).
- Latest files: schema **18** (`meta.rs` L38-41: `Latest => SchemaVersion::V18`; `storage/upgrades/mod.rs` L6-12). Same `notes`, `cards`, `revlog` tables, but:
  - decks, note types, fields, templates, tags, deck options and config are in separate tables (`upgrades/schema14_upgrade.sql`, `schema15_upgrade.sql`);
  - `decks.common` and `decks.kind` are protobuf blobs; `notetypes.config`, `fields.config`, `templates.config` are protobuf blobs. `templates.config` has `q_format` and `a_format`; `notetypes.config` has `css` and `kind` (cloze = 1). Proto: `proto/anki/notetypes.proto` L44-62, L98-104; `proto/anki/decks.proto` L52-90. Deck name is a plain text column, `Parent::Child`.
  - `col.crt` is still a column; `rollover`, `creationOffset`, `schedVer` are rows in `config`.
- Banki therefore needs a small protobuf reader for the `anki21b` path (note types, templates, CSS), or it can read the legacy JSON when it is there. A protobuf library is needed anyway for `meta` and the media map.
- **Gotcha (own test, SQLite 3.54):** the new tables use a custom collation `unicase` (`schema15_upgrade.sql`, `name text ... COLLATE unicase`). Plain `select * from decks` works without it. `order by name` or `where name = ...` fails with "no such collation sequence: unicase". So read those tables with plain `select *` and sort in JS. I found no collation API in sql.js `src/api.js` (grep "collation": nothing). Not tested in sql.js itself.
- **WAL gotcha (not tested):** Anki closes schema-18 files without switching the journal mode back to "delete": `storage/sqlite.rs` L549-555 and `storage/mod.rs` L32-34 (`has_journal_mode_delete` is true only for V11). So the file header says WAL. Test that sql.js or wa-sqlite open it from bytes.
  - **Tested with wa-sqlite 1.0 (memory file system):** the header says WAL (bytes 18 and 19 are 2). A plain read fails with "unable to open database file", because the memory file system has no shared memory. After `PRAGMA locking_mode = EXCLUSIVE` the file opens and reads. `apkg/read-apkg.ts` does this.

## 10. Browser libraries

| Need | Library | Evidence |
|---|---|---|
| Unzip | `fflate` (`unzipSync`, async `unzip` in Workers) | README: supports zip, "DEFLATE, GZIP, and Zlib data". No zstd. Zip entries from Anki are stored or deflate, so fine. `https://github.com/101arrowz/fflate` |
| zstd decode | `fzstd` (pure JS, 8 kB) | README: "High performance Zstandard decompression in a pure JavaScript, 8kB package." API `decompress(Uint8Array)`, streaming `Decompress`. Limit: max back-reference 2^25 bytes; "ultra" level 20+ and files over 32 MB may fail. Anki uses level 0 (default) so this is fine. `https://github.com/101arrowz/fzstd` |
| SQLite | `sql.js` (MIT) | README: `new SQL.Database(new Uint8Array(buf))` opens a file from bytes. `https://github.com/sql-js/sql.js` |
| SQLite (alternative) | `wa-sqlite` (MIT) | README: "WebAssembly build of SQLite with support for writing SQLite virtual filesystems completely in Javascript"; has IndexedDB and OPFS VFS. `https://github.com/rhashimoto/wa-sqlite` |
| Protobuf | any (`protobufjs`, `@bufbuild/protobuf`) | Not checked by me; the schema is in `proto/anki/import_export.proto`, `notetypes.proto`, `decks.proto`. |

- Anki's own code uses Rust `zstd`, so any standard zstd decoder works (no dictionary used: `copy_decode`, `Encoder::new(writer, 0)`).
- Big decks: the DB and media sit in memory when read this way. Not measured.

## 11. ts-fsrs and Anki state

- **Can ts-fsrs take Anki's state? Yes.** Its `Card` has `stability`, `difficulty`, `due`, `state`, `reps`, `lapses`, `scheduled_days`, `learning_steps`, `last_review`: `packages/fsrs/src/legacy/models.ts` L37-47 (marked deprecated; the new `DefaultSchedulerCardInput` has the same shape). Anki's `s` (days) and `d` (1-10) map one to one. ts-fsrs clamps difficulty to 1-10 (`models/fsrs-6/algorithm.ts` L200).
- **Pick the right model version.** ts-fsrs 6.0.1 defaults to `FSRS-7` (`src/scheduler/default-scheduler.ts` L121: `options.version ?? 'FSRS-7'`). Anki at this commit uses FSRS-6 (params field `fsrs_params_6` is the newest). banki must pass `version: 'FSRS-6'` or the intervals will not match.
- **Replay from revlog**: `Reschedule.replay()` and `.reschedule()` in `packages/fsrs/src/reschedule/reschedule.ts` L35 and L52 rebuild memory state from a history of `{rating, reviewTime}`. They skip manual ratings. It is a separate export: `ts-fsrs/reschedule` (`package.json` L22). Map Anki `ease` 1-4 to Again/Hard/Good/Easy; `revlog.id` (ms) to review time; drop `type` 4 and 5 and `ease` 0.
- **Do intervals stay the same?**
  - The simplest way to keep them: keep Anki's `due` (turn it into a date as in section 4) and only use ts-fsrs for the **next** review. Then the first "Next review" is exactly what Anki showed.
  - After that, intervals follow banki's FSRS settings. They match Anki's only if the weights, `decay` and desired retention are the same. Defaults are used in banki v1 (PRD "FSRS runs with its default settings"). A user who ran Anki's optimiser has different weights, so later intervals will differ a bit. This is a design fact, not a bug. It is not verified with a numeric test.
- Anki's FSRS maths is in Rust (`fsrs` crate 6.6.2). I did not verify that ts-fsrs and Anki give identical numbers for the same inputs.
- For cards with no memory state (SM-2): replay the revlog (above).
- **No memory state and no usable review log.** Anki starts from the card's interval and ease (commit `fd8bcb46cefe`):
  - `rslib/src/scheduler/fsrs/memory_state.rs` L409-432 (`Card::set_memory_state`): with no log item, a card that is not new and has `ivl` > 0 gets `memory_state_from_sm2(ease_factor, interval, historical_retention)`. A card with `ivl` 0 gets no state.
  - `fsrs-rs` v6.6.2 `src/inference.rs` L291-312 (`memory_state_from_sm2`), with `r` = retention, `decay` = -w20 and `factor` = 0.9^(1/decay) - 1: `S = interval * factor / (r^(1/decay) - 1)` and `D = 11 - (ease - 1) / (e^w8 * S^-w9 * (e^((1-r) * w10) - 1))`, clamped to 1..10.
  - `historical_retention` is 0.9 by default (`rslib/src/deckconfig/mod.rs` L82), so `S` = the interval. `ease` is `cards.factor` / 1000.
  - banki does the same with the default weights. A `factor` of 0 counts as 2.5 (Anki does that for a cut-off log, `memory_state.rs` L540-544).
  - With no `lrt` and no log, Anki counts 0 days since the last review (`scheduler/answering/mod.rs` L504-511). So does banki.
  - A card that an older banki imported has no interval stored. banki takes the days from the last review (or the card's `mod`) to the due date, with ease 2.5. This is banki's own estimate, not Anki's rule.

## 11a. Study days and review order

- ts-fsrs counts UTC calendar days. banki gives it the local clock moved back 4 hours, so it counts study days (`engine/day.ts`, `toStudyTime`). Stored times stay real UTC ms.
- Anki's order of a review run: learning cards due now, then the main queue, then learning cards due within the look-ahead (`rslib/src/scheduler/queue/mod.rs` L155-160). A card just rated waits behind the next learning card when the main queue is empty (`queue/learning.rs` L107-131). banki does the same.

## PRD changes needed

1. **Item 2** (media map): say that the new map is a zstd protobuf, and each media file is zstd too (not only the DB). Add: read `meta` first.
2. **Item 3**: `[sound:]` is for audio and video. Images are `<img src>` and must be scanned too.
3. **Item 4**: `due` has 3 meanings (position, unix seconds, days since creation) chosen by `queue`; days use `rollover` and `creationOffset`; filtered-deck cards use `odue`.
4. **Item 5**: memory state exists only if the user enabled FSRS (and exported with scheduling); weights come only with "Include deck presets". Pin ts-fsrs to FSRS-6.
5. **Add**: new files use schema 18 with protobuf blobs for note types and decks; `unicase` collation; WAL header. Re-import never updates existing cards (only notes, by GUID and `mod`).

## 12. What banki writes on export (`.apkg`, latest package version)

Code: `app/src/engine/export/`. Same pinned commit `fd8bcb46cefe`. The files are checked with real Anki 26.09.4: `just verify-export`.

- **Package** (`colpkg/export.rs` L139-154; `meta.rs`): zip, entries stored (no deflate): `meta` (protobuf `version = 3`), `collection.anki21b`, `media`, files `0..n`. No dummy `collection.anki2` (it only shows old Anki a "too new" note).
- **zstd**: the collection, the media list and each media file are zstd frames. banki writes raw blocks (RFC 8878 section 3.1.1.2.3), a valid frame, so it needs no compressor. Files are not smaller than the input.
- **Media list**: protobuf `MediaEntries` (`import_export.proto` L115-128): name, size, sha1. Entry `i` is the zip file `i`.
- **Tables**: schema 18 as Anki wrote them (section 9), without `COLLATE unicase`. Deck names use `\x1f` between parts. The `Default` deck row is left out: Anki makes it.
- **Note types**: a type from a new file keeps its `notetypes.config` bytes. A type from an old file is JSON; it becomes protobuf as `From<NotetypeSchema11> for Notetype` does (`rslib/src/notetype/schema11.rs` L98-121): kind, sort field, css, latex, original stock kind. Field and template configs hold only what banki keeps (names, front, back; font Arial 20, `schema11.rs` L271-286).
- **Cards** (`card/mod.rs` L42-107, `storage/card/data.rs` L18-62):
  - `type`: new 0, learning 1, review 2, relearning 3. `queue`: new 0, learning 1, review 2, paused -1 (keeps `type` and `due`).
  - `due`: new = place in the queue; learning = unix seconds; review = days since `col.crt`. `crt` is the rollover hour (4) of the day before the oldest date a card needs, so no day count is negative (`scheduler/timing.rs` L69-81). `creationOffset` is this computer's. A review date is written as banki's study day of that moment: the local date, where a day starts at 4 am. The offset is that of the moment itself, so summer time needs no slack (`export-day.test.ts`).
  - `ivl`: days from the last review to the due date, at least 1 (banki keeps no interval). `factor` 2500 (Anki's default start ease, 2.5) for a studied card, 0 for a new one: banki keeps no SM-2 ease. `reps`, `lapses`, `flags` as kept. `left` 0, `odue` 0, `odid` 0.
  - `data`: `{"s": stability, "d": difficulty, "lrt": last review in seconds}` when banki has them, else `{}`.
- **Review log**: `id` = time in ms (moved by 1 ms on a clash), `ease` = rating, `time` = answer time, `type` as `RevlogReviewKind` (`revlog/mod.rs` L65-80). banki keeps no interval or ease of a review row, so `ivl`, `lastIvl` and `factor` are 0. A reset and a cram review (kinds `reset`, `cram`) keep `factor` 0; set-due, filtered and rescheduling rows get 2500, so Anki does not read them as a reset or a cram review. banki writes the kind `filtered` for a review before its day (ADR 0008).
- **Notes**: `sfld` is the first field and `csum` 0: Anki works both out again on import (`apkg/import/notes.rs` L434).
- **Minimum Anki**: the manual says backups from 2.1.50 do not import into older Anki (`anki-manual` `src/backups.md` L48), and the `Support older Anki versions` option (`src/exporting.md` L61-66) is what makes the same new files. The Anki source has no version number for `.apkg` itself.

## 13. Card templates

Pinned commit `fd8bcb46cefe`, manual `src/templates/fields.md` and `generation.md` (read 2026-12-22). Code: `app/src/engine/template.ts` and `sides.ts`. Real Anki 26.09.4 renders the fixture `templates.apkg`; its output is in `manifest.json`.

**The language** (`rslib/src/template.rs`)

- A tag is `{{ ... }}`, taken up to the first `}}`. `<!-- ... -->` is a comment, and a tag inside it does nothing (`next_token`).
- `#`, `^`, `/` open and close a conditional (`classify_handle`). A close that does not match, or a conditional that is not closed, is a template error (`parse_inner`).
- In `a:b:Field` the field is the last part. The filter next to it runs first (`parse_inner`).
- A template that starts with `{{=<% %>=}}` uses `<% %>` (`tokens`).
- A field is empty when it holds only white space and `br` or `div` tags (`field_is_empty`).
- A field name that is not known is an error, in a replacement and in a conditional (`render_into`, `evaluate_conditional`). `c1`, `c2` ... are conditionals that are true on their own card.
- Special fields: `Tags`, `Type`, `Deck`, `Subdeck`, `CardFlag`, `Card`, `CardID` (`notetype/render.rs`, `add_special_fields`) and `FrontSide`. A note field with the same name wins.
- **Blank front.** Anki makes no card when the front shows no field (manual `generation.md`: "Anki will not create cards with empty front sides"). A card that exists and becomes blank stays until "Empty Cards", and review shows "The front of this card is blank" (`render_card`, `template_is_empty`). For a cloze type it is blank when no field has the card's number (`cloze_is_empty`).

**Filters** (`rslib/src/template_filters.rs`), and what banki does

| Filter | Anki | banki |
|---|---|---|
| `text:` | Removes tags, comments, `style` and `script`, then reads entities (`text.rs` `strip_html`) | Removes the same. Entities stay as they are, so no new tag can appear. |
| `furigana:`, `kanji:`, `kana:` | ` ?([^ >]+?)\[(.+?)\]`, with `&nbsp;` as a space; `[sound:]` is left | The same |
| `hint:` | A link that shows the field | On the front: left out, and shown with the answer. A front that has only hints shows them. |
| `type:`, `type:cloze:`, `type:nc:`, `type:ci:` | A box to type in; the answer side compares | The sides have no box. Front: nothing. Back: the field (with `cloze`, the cloze answer). The web review shows a field and compares (ADR 0012). |
| `cloze:` | The cloze text | The same, on a cloze type (`cloze.ts`) |
| empty (`::`) | Ignored | Ignored |
| `cloze-only:`, `tts`, any other filter, another filter with `type:` | Special text, speech, or an add-on | Cannot show |

**Also "cannot show":** a `<script` or `[anki:` in the template; a `[latex]` block that needs more than maths (13.1); a field used as the address of a file (`src=`, `data=`, `[sound:{{F}}]`); a template that Anki cannot read either.

**What shows:** the field values, and the template's visible words as text (entities stay, `<` and `>` are escaped). **Left out on purpose:** all template markup, attributes and comments, the text of `style`, `title` and `template` elements, static `[sound:]` marks, fields in other attributes (a link's `href`), and special fields. banki does not read CSS, so a field or a word that a template hides with CSS is shown.

**Media.** Anki does not see a file that only a bare field names (`src="{{F}}"`), so its own export can leave it out. banki keeps such a file when it has it.

### 13.1 Maths

Anki sources at `fd8bcb46cefe` and the manual `src/math.md` (read 2026-12-22). Code: `app/src/engine/maths.ts`, `cloze.ts`, `app/src/shell/maths.ts`. The fixture `maths.apkg` is made with real Anki; its output is in `manifest.json`.

**MathJax** (manual `math.md`, `ts/mathjax/index.ts`)

- Inline maths is `\( \)`. Display maths is `\[ \]`. A `$` is not a mark. MathJax draws these at review time; the field keeps the source.
- The manual says that a normal line in the editor stops MathJax, and Shift+Enter (a `br`) does not. MathJax reads `br` as a new line and skips comments; other tags part the formula. It does not look in `pre` or `code`. Entities arrive as letters, because MathJax reads the text of the page.
- `<anki-mathjax>` is the element of Anki's editor. The editor stores it as `\( \)`, or `\[ \]` with `block="true"`, and turns `br` at its ends into nothing (`ts/lib/editable/mathjax-element.svelte.ts`, `toStored`).

**Cloze in maths** (`rslib/src/cloze.rs`)

- A `}}` inside a formula closes only a cloze that was opened in the same formula (`MathJaxState`). A mark with no end after it is text.
- The `cloze` filter takes the tags out of each formula (`strip_html_inside_mathjax`). So on the front, the blank in a formula is the text `[...]` or the hint, as TeX.

**LaTeX** (`rslib/src/latex.rs`)

- The marks are `[latex]..[/latex]`, `[$]..[/$]` and `[$$]..[/$$]`, in any case. `[$]` is `$..$` and `[$$]` is a `displaymath` environment.
- Anki reads a block as text: `br` and `div` are new lines, other tags go, entities are letters (`strip_html_for_latex`).
- Anki does not draw a block at review time. It puts in a picture that desktop Anki made with a LaTeX program (`latex-<sha1>.png` or `.svg`). A `[latex]` block is a part of a LaTeX document, in text mode.

**What banki does**

- It draws `\( \)`, `\[ \]`, `<anki-mathjax>`, `[$]` and `[$$]` from the source.
- **The `[latex]` rule:** a block is shown only when the whole of it is one formula: `$..$`, `$$..$$`, `\(..\)`, `\[..\]`, or one of the environments `math`, `displaymath`, `equation`, `align`, `gather` (with or without `*`). `align` and `gather` are drawn with no numbers. All other blocks (text, two formulas, a drawing, a document) make the card "cannot show". The picture that Anki made is not used.
- A formula that Temml cannot read shows as its source. `\ce` and `\pu` work: they are from mhchem, the add-on of Temml.
- MathJax macros that a template sets with a script are not read: such a template is "cannot show".

- **Image occlusion** (stock kind 6) does not use this: its template draws with a script, so banki reads its fields (`docs/adr/0009-image-occlusion.md`). The export writes the field tags for it.

## 14. Text files (`.txt`, `.csv`, `.tsv`)

Date: 2026-12-22. Code: `app/src/engine/import/list.ts`. Sources: `rslib/src/import_export/text/csv/` at the pinned commit `fd8bcb46cefe`, and `anki-manual` `src/importing/text-files.md` ("File Headers").

- **Header lines** are `#key:value` lines at the top (Anki 2.1.54 and later). Keys: `separator`, `html`, `tags`, `columns`, `notetype`, `deck`, `notetype column`, `deck column`, `tags column`, `guid column` (manual table), and `match scope`, `if matches` (`metadata.rs`, `parse_meta_value`). Keys ignore case.
- **separator**: `Comma`, `Semicolon`, `Tab`, `Space`, `Pipe`, `Colon`, or the sign itself (`metadata.rs`, `delimiter_from_value`). Anki drops separators that a spreadsheet added after the value, so does banki.
- **html**: `true` or `false`. With `false`, Anki escapes the field and writes a line break as `<br>` (`import.rs`, `stringify_fn`).
- **Column numbers** start at 1. A guid, note type, deck or tags column is not a field (`metadata.rs`, `meta_columns`). Tags in one column are split at spaces (`import.rs`, `gather_tags`).
- **Comments**: the CSV reader takes each line that starts with `#` as a comment (`import.rs`, `build_csv_reader`). The export writer quotes a field that starts with `#` (`export.rs`, the same `comment` setting).
- **What Anki writes** (`export.rs`, `write_file_header`, `write_note_file_header`): `#separator:tab`, `#html:...`, then `#guid column`, `#notetype column`, `#deck column`, `#tags column` when the export has them. Quoting is standard CSV.

**Where banki differs, by choice**

- A `#` line is a header or a comment only when the file starts with a known header line. In a list without one, "#hashtag - a tag" is a card.
- `#columns`, `#notetype`, `#notetype column`, `#match scope` and `#if matches` change nothing: banki has one card type and its own rule for a card that is there already.
- `#deck` and the deck column only give the name of a new deck, when they name one deck.
- Anki guesses `html` from the content when there is no line. banki takes it as text.
- The old `tags:` first line is not read.

## 15. New cards a day

Source: ankitects/anki at fd8bcb46cefe.

- Each deck points at a preset. The preset holds the number. Latest format: table `deck_config`, protobuf `DeckConfig.Config.new_per_day` is field 9 (`proto/anki/deck_config.proto`). `decks.kind` holds `Deck.Normal` in field 1, with `config_id` (field 1) and the deck's own `new_limit` (field 7, optional) (`proto/anki/decks.proto`).
- Old format: `col.dconf` is JSON by preset id, with `new.perDay`. A deck has `conf` (the preset id) and `newLimit` (`rslib/src/decks/schema11.rs`, `rslib/src/deckconfig/schema11.rs`).
- Anki's default is 20 (`rslib/src/deckconfig/mod.rs` L44).
- An export without deck presets sets each deck to preset 1 and takes away `new_limit` (`rslib/src/import_export/gather.rs`, `reset_decks`). So the file then says Anki's default, not the person's number.

banki takes the deck's own limit, else the preset's number when it is not 20.
