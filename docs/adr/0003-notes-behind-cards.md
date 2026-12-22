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

## Sides from the templates

Decided 2026-12-22 (issue #29). Before, field 0 was always the front. Many shared decks change their note type, so banki showed the wrong side or lost a field.

- **Read at view time from `note.source`.** There is no migration and no stored copy of the sides. So cards that are already imported get the right sides, and an old backup restores as before. Code: `engine/template.ts` (the language) and `engine/sides.ts` (what a card shows).
- **A side is what the template shows**, in order: the field values after the filters, and the template's own words as escaped text. Without the words, "Capital of {{Country}}?" and "Flag of {{Country}}?" ask the same thing. No markup, attribute, style or comment of the template is used. So no script and no remote file can come from a template.
- **Lines.** A block tag or `br` starts a new line. One line is bare; more lines get a block each. A side that is one value and no words is that value as it is.
- **No label alone.** A hint on the front, an empty hint, a type box on the front, a special field and `{{FrontSide}}` are not shown. The words around one go too: all of them on its line, from the field before it to the field after it. A hint comes back with its words on the answer. A label on a different line stays.
- **The back does not say the front again.** A line with words is left out when the front has the same line. A line of fields only loses each value that the front shows. So "The capital of {{Country}} is {{Capital}}." stays whole. A cloze card is different: its back takes the place of its front.
- **Cannot show** (the card is kept, with its text): a template banki cannot read (research section 13), a `[latex]` block that needs more than maths (ADR 0007), a front that is blank in Anki (the card is in the file, but Anki shows only an error for it), and image occlusion.
- **A side is editable when it has one field, shown as stored.** The words of the template do not count: the editor opens the stored field (`Card.editable`), not the side. A side with two fields, or a field that a filter changes, is read-only. A side whose one field is empty is editable. Cloze cards stay read-only.
- **The stored `note.kind` does not decide what a card shows.** It stays the kind of the note type at import, and "Update it" compares it, so decks that are here still update.
- **Search looks at the words the sides show**, not at the stored HTML. This includes the words of the template, so search finds what the card list shows. The cost: a word that a template uses finds every card of its type. It runs in the engine, not in SQL. The engine keeps the words of the cards it has read until the next write.

## Alternatives

- **Leave the template's words out:** short sides, but cards that differ only in those words cannot be told apart.
- **Store the sides at import:** fast to read, but needs a migration, cards that are here would need a rewrite, and every edit would have to work them out again.

- **Text on the card:** simpler now, but an import of a two-way note would give two cards with separate text, and editing one would not change the other. We would have to rebuild notes later.

## Files named by a field

A template can use a field as the address of a file: `src="{{File}}"`, `[sound:{{Clip}}]`, `src="flag-{{Code}}.png"`. banki cannot show such a card yet, but cleanup and export keep the file (`apkg/media.ts`, `fieldAddresses`).
