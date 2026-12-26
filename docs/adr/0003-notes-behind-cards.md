# Notes behind cards

Decided 2026-12-18 by the lead.

The user sees **Cards**: a front and a back. Anki keeps the text in a **note**, and one note can make more than one card (a two-way note makes two). banki does the same inside, so an Anki import keeps its shape and a later export can give it back.

- **Note:** holds the text (`fields`), the field names, tags, a `guid`, a `kind` (`basic`, `reversed`, `cloze` or `other`) and, for imports, Anki's own note type, templates and css (`source`).
- **Card:** points at one note (`note_id`) and says which of its cards it is (`ord`, the template number). It also holds the deck and the schedule.
- **Front and back** are worked out by the engine, each time it reads a card (2026-12-22, see below). A note that banki made has no `source`: field 0 is the front and field 1 the back.
- **A card made in banki** is a `basic` note with one card and a new random `guid`.
- **Edit** changes the note's fields. So both cards of a two-way note change together. A card reports `linked: true` when another card of its note shows a field that an edit of this card changes. `cardsChanged` counts those cards, this one too.
- **Delete** removes the card, and its note when no card is left. Undo puts both back.
- **A deleted deck is not "here" for an import.** The file's cards come in as if the deck was gone. The deleted cards keep their progress under a new `guid`, so Undo gives both. A deleted deck with the same name as a new one gets "(2)".
- **Undo of a deleted card after an import of the same file** gives both cards. The card that comes back gets its own note when its place on the note is filled.
- **The public engine talks in cards only.** The word "note" never shows in the app.
- **Imported text is kept as it is.** The import stores note fields as Anki wrote them, HTML and all, because a later export needs them. Cleaning (no scripts, no remote content) happens at render time, in the review ticket. The import never runs a script.

## Two-way cards made in banki

Decided 2026-12-22 (issue #34).

- **One note, two cards.** The note's `kind` is `reversed`, with no `source`. Card 0 asks field 0, card 1 asks field 1. An edit changes both, and a delete takes one card only.
- **The export gives Anki's stock "Basic (and reversed card)"** note type. A note with one of its two cards deleted keeps that type and its one card. An import of the file gives the same note.
- **Apart in a review.** One card of a note can give the answer to another. So after a rating, the other cards of that note wait behind 5 other ratings, or as many as the run has. This holds for imported notes and cloze cards too. Only the order in the run changes: no card moves to another day, and learning cards keep their time. Anki can also put the other card off to the next day ("bury"). banki does not.

## Moves

Decided 2026-12-22 (issue #33). Cards and decks can move, and a deck can have new sub-decks.

- **A move changes `card.deck_id` only.** Schedule, history, pause, flags and the place in the line of new cards stay. So the two cards of a note can be in two decks. They still share the text: an edit changes both, and a delete or an export takes only the card in question.
- **New cards a day counts by the deck the card is in now.** A new card that was studied today and then moved counts for the deck it moved to.
- **A card that moves during a review stays in that run.**
- **Each write is one transaction, and gives its own Undo.** Ids go to SQLite as one JSON array, so 5,000 cards are one parameter. Code: `engine/move.ts`. An Undo refuses when the deck it would put something back in is deleted.
- **A name that is taken gets "(2)",** or the next free number, as an import does. This is for a deck that moves, a new sub-deck, and a new name for a sub-deck. Two sub-decks of one deck cannot have one name: Anki's file cannot hold that.
- **"Update it" never moves a card.** A new card of the file goes to the deck here that holds that deck of the file (the same full name, else most of its cards). A deck with no card of its own takes the parent of its moved sub-deck, when the names are the same.
- **"Update it" makes a deck only when it brings a new card,** in it or below it. So a deck that you moved or deleted does not come back empty because its cards are now elsewhere. The result names the deck that holds the cards.

## Sides from the templates

Decided 2026-12-22 (issue #29). Before, field 0 was always the front. Many shared decks change their note type, so banki showed the wrong side or lost a field.

- **Read at view time from `note.source`.** There is no migration and no stored copy of the sides. So cards that are already imported get the right sides, and an old backup restores as before. Code: `engine/template.ts` (the language) and `engine/sides.ts` (what a card shows).
- **A side is what the template shows**, in order: the field values after the filters, and the template's own words as escaped text. Without the words, "Capital of {{Country}}?" and "Flag of {{Country}}?" ask the same thing. No markup, attribute, style or comment of the template is used. So no script and no remote file can come from a template.
- **Lines.** A block tag or `br` starts a new line. One line is bare; more lines get a block each. A side that is one value and no words is that value as it is.
- **Small lines** (2026-12-26). A front can have a word and a label ("er", "verb"). The label shows small when the deck's own CSS, inline style or element makes it clearly smaller than the largest line (85% or less). The font size is the only thing banki reads from the CSS (`engine/text-size.ts`), and it goes out as one class of banki's own. The answer has one size.
- **No label alone.** A hint on the front, an empty hint, a type box on the front, a special field and `{{FrontSide}}` are not shown. The words around one go too: all of them on its line, from the field before it to the field after it. A hint comes back with its words on the answer. A label on a different line stays.
- **The back does not say the front again.** A line with words is left out when the front has the same line. A line of fields only loses each value that the front shows. So "The capital of {{Country}} is {{Capital}}." stays whole. A cloze card is different: its back takes the place of its front.
- **Cannot show** (the card is kept, with its text): a template banki cannot read (research section 13), a `[latex]` block that needs more than maths (ADR 0007), a front that is blank in Anki (the card is in the file, but Anki shows only an error for it), and an image occlusion card with no picture or no shape of its number. Image occlusion itself shows (ADR 0009).
- **A side is editable when it has one field, shown as stored.** The words of the template do not count: the editor opens the stored field (`Card.editable`), not the side. A side with two fields, or a field that a filter changes, is read-only. A side whose one field is empty is editable. A cloze card has no editable side: it has its own editor (ADR 0016).
- **The stored `note.kind` does not decide what a card shows.** It stays the kind of the note type at import, and "Update it" compares it, so decks that are here still update.
- **Search looks at the words the sides show**, not at the stored HTML. This includes the words of the template, so search finds what the card list shows. The cost: a word that a template uses finds every card of its type. It runs in the engine, not in SQL. The engine keeps the words of the cards it has read until the next write.

## Alternatives

- **Leave the template's words out:** short sides, but cards that differ only in those words cannot be told apart.
- **Store the sides at import:** fast to read, but needs a migration, cards that are here would need a rewrite, and every edit would have to work them out again.

- **Text on the card:** simpler now, but an import of a two-way note would give two cards with separate text, and editing one would not change the other. We would have to rebuild notes later.

## The stored flag: can banki show the card?

Decided 2026-12-22 (issue #25). A card that banki cannot show stays out of the due and new counts and out of the review. The deck lists it, and export keeps it.

- **The problem.** The counts and the review queue are SQL, and must be fast with 20,000 cards. What a card shows comes from its template, worked out in TypeScript.
- **`card.shows`** holds the answer: 1 yes, 0 no, below 0 not worked out. It is the only thing about the sides that is stored. It is not `note.kind`.
- **Not worked out is the start state.** A new row has -1. A trigger on `note` sets -1 on its cards when the fields, field names, tags, kind or note type change. So a write that the engine does not know of cannot leave an old answer.
- **`settleShows`** (`engine/shows.ts`) works out the rows with no answer. It runs before each query that reads the flag. With nothing to do it is one look in a partial index.
- **Import** writes the answer with the card, because it has the template in hand. For a note that is here ("Update it") it leaves -1.
- **Undo of a delete and restore** set -1. A backup can hold answers from other rules.
- **New rules.** `SHOWN_RULES` is a hash of `sides.ts`, `template.ts`, `cloze.ts` and `maths.ts`. The table `shown_rules` says which hash made the flags. At start, another hash sets every flag to -1. A test fails when the code changes and the hash does not. Thus a change to these files, also to a comment, costs one new pass.
- **Cost.** The first pass over 20,000 cards takes about 0.25 s in Node, and 0.6 to 2.6 s in Chromium on a desktop computer (three runs, after a restore). After that, the deck list takes about 10 ms, and the start of a run 1 to 12 ms.
- **The schedule does not change.** The flag is not progress. The Skip state in Review stays as a safety net.

Alternative: a version number that a person raises. It is easy to forget, and then the flags are old and nothing says so.

## Files named by a field

A template can use a field as the address of a file: `src="{{File}}"`, `[sound:{{Clip}}]`, `src="flag-{{Code}}.png"`. banki cannot show such a card yet, but cleanup and export keep the file (`apkg/media.ts`, `fieldAddresses`).
