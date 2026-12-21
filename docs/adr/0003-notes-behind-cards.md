# Notes behind cards

Decided 2026-12-18 by the lead.

The user sees **Cards**: a front and a back. Anki keeps the text in a **note**, and one note can make more than one card (a two-way note makes two). banki does the same inside, so an Anki import keeps its shape and a later export can give it back.

- **Note:** holds the text (`fields`), the field names, tags, a `guid`, a `kind` (`basic`, `reversed`, `cloze` or `other`) and, for imports, Anki's own note type, templates and css (`source`).
- **Card:** points at one note (`note_id`) and says which of its cards it is (`ord`, the template number). It also holds the deck and the schedule.
- **Front and back** are worked out by the engine. `basic`: field 0 is the front and field 1 the back. `reversed`: card 1 swaps them. `cloze` and `other` are read-only for now.
- **A card made in banki** is a `basic` note with one card and a new random `guid`.
- **Edit** changes the note's fields. So both cards of a two-way note change together. A card reports `linked: true` when its note has more than one card.
- **Delete** removes the card, and its note when no card is left. Undo puts both back.
- **A deleted deck is not "here" for an import.** The file's cards come in as if the deck was gone. The deleted cards keep their progress under a new `guid`, so Undo gives both. A deleted deck with the same name as a new one gets "(2)".
- **Undo of a deleted card after an import of the same file** gives both cards. The card that comes back gets its own note when its place on the note is filled.
- **The public engine talks in cards only.** The word "note" never shows in the app.
- **Imported text is kept as it is.** The import stores note fields as Anki wrote them, HTML and all, because a later export needs them. Cleaning (no scripts, no remote content) happens at render time, in the review ticket. The import never runs a script.

## Alternatives

- **Text on the card:** simpler now, but an import of a two-way note would give two cards with separate text, and editing one would not change the other. We would have to rebuild notes later.
