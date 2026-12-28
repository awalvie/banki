# Start a card again, the order of new cards, and undo of an import

Decided 2026-12-22 (issue #46).

## Start a card again

This is Anki's "Forget" (`rslib/src/scheduler/new.rs`, `schedule_as_new` and `reschedule_cards_as_new`).

- The card becomes new: no due time, no interval, no FSRS memory, learning step 0.
- It keeps the counts of reviews and lapses, as Anki does by default (`ResetCounts` is off, `rslib/src/config/bool.rs`). So an **Often forgotten** card stays often forgotten.
- It keeps its place in the line of new cards (Anki: "restore original position", on by default). A card with no place goes by the order it was added.
- It keeps its star, its tags and its pause. Anki unpauses a card that it forgets. banki does not: a pause is a choice of the person.
- The log gets Anki's reset row: kind `reset`, rating 0 (`revlog/mod.rs`, a Manual row with ease factor 0). The row keeps the old schedule in `before`. It is not a rating: progress and the backup hint do not count it.
- A card that is new stays as it is.
- Today's limit of new cards counts a card once a day, also when it is started again and seen again.
- No confirm: **Undo** puts the old schedule back and takes the row out. A card that was rated in between keeps its new schedule.

**Export:** the card goes out as a new card (type 0, queue 0, its position) with no memory data, and the row as a Manual row with ease factor 0.

**FSRS from the log:** an import that builds the memory again starts after the last reset row, in banki (`import/answers.ts`) as in Anki (`scheduler/fsrs/params.rs`). An **Update it** from an older file does not bring the old schedule back, because the reset row is newer.

## Card history

The editor lists the review log of a card. banki does not keep the interval of a row, so the next step of a rating comes from the schedule before the next row, or from the card. Rows from Anki keep no schedule: they show the rating only. Rows with no rating: `reset` is "Started again", `manual` is "Due date set by hand" (Anki's "Set due date"), and `rescheduled` (a change that Anki makes to many cards by itself) is left out. The kinds are `RevlogReviewKind` in `rslib/src/revlog/mod.rs`.

## Order of new cards

Each deck has **As added** or **Mixed**, like its number of new cards a day. A sub-deck has its own.

- Mixed sorts by a number made from the card's id. It is the same at every read and on every day, and no card is written. Anki's random order is fixed too: it gives random positions when cards are added.
- **Import** takes Anki's choice from the deck preset: random insert order, or a random gather or sort order of new cards (`proto/anki/deck_config.proto`; `deckconfig/schema11.rs` for old files). Else the deck is As added. A file with no presets says nothing.
- **Export** does not write it. banki writes one preset, Anki's default. A second preset would add presets to the person's Anki, which is not safe. So a Mixed deck is As added after a round trip.

## Undo of an import

- **A new import only** (also **Keep both**). It takes out its cards, with their notes and log rows, its decks, and its media files that no note uses. A file whose name starts with `_` stays.
- A deck with a card or a sub-deck that the person made stays. A card of the import that was edited or moved since goes too.
- It is not offered after a card of the import was rated or started again in banki, so no review is lost.
- It changes nothing that the import did to deleted decks to make room (a new name or note id).
- **Update it** has no undo. It changes notes and schedules that were there. An undo needs a copy of each old row before the write. That is possible, but it is more code and more risk than the case is worth now.
- **An import to a deck** (`into`) can be taken back when no note of the file was here before: it only added cards.
- The offer is on the result screen only. It is gone after a reload.

30,000 cards with 30,000 log rows: the undo takes under 0.2 s in SQLite in memory (Node). The import takes 1.9 s.
