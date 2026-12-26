# Settings

Decided 2026-12-22 (issue #49). One short page for the choices that hold for the whole app: no tabs, no second level. The web and the phone app have it (issue #47). The engine part is in `app/src/engine`.

## The page

The **Settings** button takes the place of the theme and About buttons: the foot of the sidebar, and the top bar of a phone. Search stays. Ctrl+K also opens the page. The page has the band of the other pages and the panels of Progress. Each choice is saved as soon as it is picked: there is no Save button and no Undo, because the old value is one press away.

- **Theme:** System, Light, Dark.
- **New cards a day:** the start value of a new deck (10). A deck keeps its own number.
- **How well to remember:** 80, 85, 90 (start) or 95 percent, for every deck.
- **Day starts at:** midnight to 6 am (start: 4 am).
- **Play sound automatically:** the start value of a new top deck (on).
- Buttons: **Backup**, **About banki**, and on a wide window **Keyboard shortcuts**.

Not on the page: accounts, colours, fonts, FSRS weights.

In a tab that has no decks (another tab has them, or they did not open), the page shows the theme and the buttons, and not **Study**.

A later "who is studying" row can go at the top of the page, over the Theme panel. It is not built.

## Where the choices are

- The table `setting` (one row per choice that was changed) holds all but the theme. So a backup carries them and a restore brings them back. A backup from before this page has no rows: after its restore, the choices are the start values.
- A value that banki does not offer (a backup file can hold anything) counts as the start value.
- **The theme stays in `localStorage`** (on the phone: `expo-sqlite/kv-store`, a file of its own). It is about one screen: a phone at night and a desk in daylight can differ. The page also needs it before the store is open, else the first paint has the wrong colours.

## How well to remember

This is the desired retention of FSRS. ts-fsrs takes it as `desiredRetention` of `DefaultScheduler`. Higher gives shorter intervals, so more reviews. It is used only when a rating is given. No saved due date, stability or difficulty changes when the choice changes (`engine/settings.test.ts`). A few steps and not a number field: a value such as 99 gives a very large number of reviews.

## The day

`engine/day.ts` is the one place that holds the hour. `loadSettings` puts it there. The engine calls it at the start, after a save and after a restore. The import and the export call it too, because they run in the worker of the store, which has its own copy of the code.

### A new hour moves the cards that are due at the start of a day

A saved due date is a time, not a day. A card from an import is due at the start of its study day, to the millisecond. With a later hour, that time is in the day before, so a whole Anki deck would be due one day early. Thus, when the hour changes:

- A card that is not new, with a due time exactly on the old start of a study day, moves to the new start of the **same** study day. This is in the same transaction as the choice. The old hour gives the old times again.
- This covers review and relearning cards, and learning cards whose next step is some days away (Anki gives these a day, not a time). Paused cards and cards in deleted decks move too.
- On a night when the clock skips the hour, the day starts when the clock goes on (2 am is 3 am). The move back still finds the card.
- Every other due time stays. A card that was rated in banki has the time of its rating. If that time is between the old hour and the new hour, the card is on the day before or after, until its next rating. The same is true for an imported card after a change of time zone, because its time is not the start of a day there.
- A rated card whose time is by chance exactly the old start, to the millisecond, moves with the others. It stays on its day.
- The review history keeps the times that it had.

An export writes the hour as Anki's `rollover`.

## New decks

- **New cards a day** is the start value for a deck that you make, a deck from a list and a deck from an import.
- An imported deck keeps the number that the person chose in Anki: the deck's own limit, or the number of its preset. Anki's default (20) is not a choice, and a file that was exported without presets says 20 for every deck (`docs/research-apkg.md` section 15). Thus 20 gives the start value of banki.
- **Play sound automatically** is saved as the study options of a new top deck when it is off (ADR 0012). A sub-deck has no options of its own, so it follows its parent.
- Decks that are there do not change.
