# Progress: what is coming, and how well you remember

Decided 2026-12-22 (issue #39). The web had it first; the phone app has it too (issue #47).

## The screen

`#/progress` shows all decks. `#/progress/<deck id>` shows one deck with its sub-decks. The engine gives all numbers in one call, `progress(deckId?)`.

Cards in a deleted deck, and cards that banki cannot show, are not counted. Their history is not counted also. No streak, goal, score or comparison with an earlier time.

A study day starts at 4 am local time. A change to or from summer time does not move it (`engine/progress.test.ts`).

## Due

- The cards that are due on each of the next 30 study days, today included.
- The bar of today holds all overdue cards.
- This is only the cards that are known now. It is not a forecast: banki does not guess your future ratings, so a card that you rate today does not show a second time later in the 30 days.
- New cards are not in it. Paused cards are not in it, because they are not coming.
- Learning cards that are due later today are in the bar of today. The deck list counts them only when they are due within 20 minutes.

## Remembered

The share of the answers to known cards that were not Again, in the last 30 study days. Anki calls this true retention.

Source: Anki at commit `fd8bcb46cefe`.

- `rslib/src/stats/graphs/retention.rs`, `calculate_true_retention`: a row counts when `has_rating_and_affects_scheduling()` is true, and its kind is `Review` or its last interval is 1 day or more. Button 1 is failed. All other buttons are passed. Each such review counts, also when a card has two on one day.
- `rslib/src/revlog/mod.rs`, `has_rating_and_affects_scheduling`: the row has a button (not a reset, "Set due date" or a reschedule, which have button 0), and it is not a cram (a `Filtered` row with ease factor 0).

banki counts a history row when its button is 1 to 4 and its kind is `review` or `filtered` (a review before its day, ADR 0008). Cram rows have their own kind, `cram`, so they are not counted.

**One difference.** banki does not keep the interval of a history row. Thus a `learn` or `relearn` row from Anki with a last interval of 1 day or more is not counted. Anki counts it. Such a row occurs only with learning steps of 1 day or more.

**Fewer than 20 reviews: no percentage.** The screen does not show the panel. banki does not say if a number is good or bad. A percentage does not round to 100 or to 0 when it is not exactly that.

## Where the cards are

Learning (also relearning), known under 21 days, known 21 days or more. The 21 days are Anki's line between young and mature cards (`rslib/src/stats/graphs/card_counts.rs`). The interval is the number of study days from the last review to the due date. A paused card is only in **Paused**, as Anki counts suspended cards apart. The row shows only when there are paused cards. On the screen they are "Learning", "Known" and "Known well", the parts of one bar. New and paused cards are only a number: in the bar, 10,000 new cards make all others a dot (2026-12-26).

## Done

For each of the last 30 study days: the cards answered (each card one time a day) and the sum of the answer times. History from an Anki import counts. A row with no button is not an answer. A cram answer counts here, because you did the work.

## Charts

The engine gives 30 days. A chart shows from the first day with an answer, or to the last day with cards due, and at least 7 days (`shell/progress-words.ts`). Cards and time are one chart: the bar is cards, and the line above says both.

Made by hand in SVG and CSS, with no chart library (`shell/progress-chart.tsx`). A chart of 10 days or fewer has its numbers and days on it, and nothing to pick. A longer one is one tab stop with the role `slider`: a pointer, a finger or the arrow keys pick a day, and a line above the chart says it. A table that only a screen reader sees holds all days. The picked bar has another colour and a mark under it. A day with no cards is a plain piece of the base line, with no colour.

## Speed

The time for one deck or for all decks, with 20,000 cards and 200,000 history rows (measured 2026-12-22 on the owner's computer):

| Where | History over 2 years | All history in the last 30 days |
|---|---|---|
| SQLite in memory (Node) | 75 ms | 290 ms |
| Browser, OPFS: time until the screen shows | 70 to 90 ms | not measured |
| Browser, IndexedDB (plain `http`): the same | 320 to 460 ms | not measured |

No new index and no migration are necessary.
