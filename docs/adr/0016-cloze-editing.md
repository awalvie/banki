# Making and editing fill-the-blank cards

Decided 2026-12-22 (issue #43).

banki makes and edits cloze cards on the web. A card made here is a note of Anki's own **Cloze** type (fields Text and Back Extra).

## What Anki does

From `ankitects/anki` at `fd8bcb46cefe` and the manual (`ankitects/anki-manual`, `main`, read 2026-12-22):

| What | File |
|---|---|
| Note type: cloze kind, stock kind 5, fields Text (tag 0) and Back Extra (tag 1), `{{cloze:Text}}` | `rslib/src/notetype/stock.rs` `cloze`, `proto/anki/notetypes.proto` `ClozeField` |
| A new blank takes the highest number of all fields, plus 1. Ctrl+Shift+C | `ts/routes/editor/ClozeButtons.svelte` |
| A card is made for each number that has none, card ord = number - 1, 499 at most | `rslib/src/notetype/cardgen.rs` `new_cards_required_cloze` |
| A number that goes leaves its card, which is then blank. **Tools > Empty Cards** removes it | manual `templates/errors.md` "Single empty cards", `rslib/src/notetype/emptycards.rs` |
| One number on two blanks is one card. Blanks can nest | manual `editing.md` "Cloze Deletion" |

## Decisions

- **The field keeps Anki's marks.** The editor shows `{{c1::Oslo::city}}`, and writes only the fields that you changed. Nested blanks, one number twice, `c1,2`, hints, maths and HTML stay as they are. A field with formatting shows its source, as other cards do.
- **Changes are read back before they are made** (`engine/cloze-edit.ts`). **Hide this** is refused when the words are half of a blank, a tag, a sound or a formula, are in a hint, or hold `::`. A `}` that would end the blank too early gets a space after it (`}}` in maths becomes `} }`).
- **A hint** has its own field in the list, when it is the last part of its blank. Else it is edited in the text.
- **Numbers.** A new blank takes a number that no blank has or had when the card opened, so it never takes over another card. A blank that stays keeps its number, and its card keeps its progress.
- **A removed number takes its card**, with Undo. Anki keeps the blank card until Empty Cards. banki has no such tool, and picture cards do the same (ADR 0009). A card that you deleted does not come back.
- **One engine path** for picture and cloze notes (`engine/note-cards.ts`).
- **Fields.** The editor shows the fields that the templates name. Other fields are not changed. Blanks can be made in the fields that have the `cloze` filter.
- **A new card** is a cloze card when its front has a blank. The back is optional.
- **Already in this deck** compares the whole text, with the words of the blanks. The first field of a cloze note counts, as Anki's duplicate check does.
- **A cloze note made here** has the stored kind `cloze`, as an import writes it. Thus "Update it" matches the two.
- **The phone** makes and edits them as the web does (2026-12-22, issue #47).
