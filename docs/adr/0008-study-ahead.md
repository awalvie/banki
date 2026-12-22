# Study ahead, and the backup hint after many ratings

Decided 2026-12-22 (issue #35).

## Study ahead

When a deck is done for today, Done can offer the reviews of tomorrow.

- **Which cards.** Cards in the review state that are due on the next study day (the day starts at 4 am), in the deck and its sub-decks. No new card, no card in learning or relearning, no paused card, no card that banki cannot show.
- **Not a card rated today.** It was just seen. Without this rule, a card with a short interval comes again a minute after its rating. Anki does not have this rule.
- **Only when the deck has nothing for today.** A skipped card keeps the offer away.
- **A rating is a real rating.** FSRS gets the true time since the last review. An early review gives a smaller gain in stability than a review on the day. Undo works as always.
- **The card does not come back sooner.** In FSRS-6 (ts-fsrs 6.0.1), Hard gives at least 1 day, Good at least 2 and Easy at least 3. The offered card is due tomorrow at the latest. Thus no rating but Again gives an earlier day than before. Again is a lapse, as always. A test covers this (`engine/ahead.test.ts`).
- **The history row** has the kind `filtered`, which is what Anki writes for a review before its day. The export gives it an ease factor that is not 0, so Anki counts it as an answer and not as a cram.
- **Order.** The run keeps the two cards of one note apart, as every run does.
- **On Done** there are 3 buttons at most. When another deck has cards and "Study 10 more" shows, banki does not offer study ahead.

### Sources

- Anki manual, "Custom Study" (Review ahead) and "Reviewing Ahead": https://docs.ankiweb.net/filtered-decks.html (repo `ankitects/anki-manual`, commit `5e42c2c`). Anki makes a filtered deck with `prop:due<=N`. It says that this is "not appropriate for repeated use".
- Anki `rslib/src/scheduler/states/review.rs` (commit `fd8bcb4`): `revlog_kind` gives `Filtered` for a review before its day.
- Anki `rslib/src/revlog/mod.rs`: a `Filtered` row with ease factor 0 is a cram. With another factor it counts for scheduling.
- Anki `rslib/src/scheduler/answering/mod.rs`: with FSRS, Anki gives the scheduler the days since the last review.
- ts-fsrs 6.0.1, `reviewState` and `calculateScheduleDays`: the interval comes from the elapsed days, and Good is at least 1 day more than Hard.

## The backup hint

The dot on Backup comes back after **200 ratings** since the last backup or restore. It also shows after a change of decks or cards, as before.

- **Why count ratings.** A rating changes no card, but the progress is data that a person does not want to lose.
- **Why 200.** With 10 new cards a day, a person gives about 100 ratings a day after some months. Then the dot comes back after 2 days. With a small deck it takes one or two weeks. Below 200, the dot is on after almost every session, and a dot that is always on says nothing.
- **What shows.** The same dot and the line "Changes since your last backup." No number, no toast, no setting.
- **How.** No counter is stored. The engine counts the history rows of banki after the time of the last backup or restore (`banki.backup.since` in the browser). So an Undo takes a rating off, and the history of a restored file does not count.
- **The phone app** has the same rule. It keeps the time of the last backup or restore in its state file. A file from before this rule counts from its last backup.
