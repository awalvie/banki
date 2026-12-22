# CSV, print, the same front, find and replace

Decided 2026-12-22 (issue #45). Web only. No migration.

## CSV file

- **One row for each card that banki can show**, also paused cards: `front`, `back`, `tags`, `deck`. The deck starts at the deck you export, as `Norsk::Verb`. Code: `engine/deck-sheet.ts`, `shell/csv.ts`.
- **The words of a side as plain text.** Formatting goes. Lines stay. Pictures and sounds do not go along, and banki says so when the deck has some. A side with only a picture is an empty cell.
- **The list import reads it back.** It knows the first line `front,back,tags,deck`. So it splits at that sign and not at a semicolon in the text, and it puts the tags and the deck in their places. A spreadsheet that saves with semicolons or tabs keeps this line, so that file reads too. As with each list, all cards go to one deck.
- **All cells are in quotes. The file starts with a byte order mark.** Excel reads a UTF-8 file without one in the old code page of the computer, so "å" comes out wrong ([Microsoft](https://support.microsoft.com/en-us/office/opening-csv-utf-8-files-correctly-in-excel-8a935af5-3416-4edd-ba7e-3dfd2bc4a032)). LibreOffice reads both.
- **Formulas.** A spreadsheet can run a cell that starts with `=`, `+`, `-` or `@` ([OWASP, CSV injection](https://community.owasp.org/attacks/CSV_Injection)). banki puts a tab before such a cell, inside the quotes, which OWASP gives for Excel. The list import trims cells, so the text comes back as it was. A plain number such as `-5` gets no tab. LibreOffice 26.8 was tried: `=1+1` alone is a formula, and with the tab it is text.
- A single quote before the cell was not used: a spreadsheet shows it, and it would change the text.
- **Limits.** The list import takes 2 MB at most, so the file of a very large deck does not come back in one piece. A comma file opened by a double click in Excel with a Norwegian locale can show all in one column; "From Text/CSV" reads it.

## Print

- The browser prints a page in the app, `#/print/<deck>`. No PDF library.
- The card text goes through `CardContent`, so it is cleaned as everywhere, and pictures and maths show.
- Print styles: black on white also from dark mode (`tokens.css`), no nav, no buttons, and `break-inside: avoid` on each row. A row taller than a page must split.
- **1,000 cards at a time**, with Previous and Next. 20,000 rows of cleaned card text at once make the browser slow. A print of 20,000 cards is 20 parts.

## Already in this deck

- While you add or edit, banki compares the words of the front with the words of the other fronts in the deck and its sub-decks: no tags, any capitals, NFC, one space. A front with no words (a picture) is not compared. Two cards with the same words and other pictures are told as the same.
- It looks 400 ms after the last key, and reads the words from the cache that search uses (ADR 0003). It never blocks Save.

## Find and replace

- In the selected cards. Plain text, no patterns, one choice: **Match capitals**. Code: `engine/replace.ts`.
- **Only text changes.** Tags and their attributes (so picture and file addresses), sounds, cloze marks and whole formulas stay byte for byte. Not only the commands in a formula: a change inside one can break it. A hit does not reach over a tag, so "hus" is not found in `h<b>us</b>`. An entity is read as its sign, so "&" finds `&amp;`, and "amp" does not.
- **Only sides that banki can edit** (ADR 0003). The sheet says how many other sides have the text. A side that would have nothing left stays.
- **Cloze cards** (ADR 0016): the text with the blanks changes, and the one other field of the answer. Words in hints change too. More other fields stay.
- **A two-way note changes once**, also when both its cards are selected. Its other card changes too when it is not selected, and the count has it.
- One transaction, which sets the note's `mod`. Undo writes the old text and `mod` back, and leaves a note that was edited since.
- Tags of the note are not text of the card, so they never change.
