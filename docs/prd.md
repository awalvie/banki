# banki v1: product spec and user flow

Sources: `PRODUCT.md`, `docs/design/01-brief.md`, `content.md`, `DESIGN.md`, `research-user-voice.md` (quotes below come from there).
Copy marked _(new)_ is not in `content.md` yet. The owner must approve it.

## 1. Problem, who, goals

- **Problem:** Anki's scheduler is good, its shell is not. "I wish somebody would take the bones of Anki and write a good frontend for it."
- **Who:** Anki users who want out of the dated UI but will not leave their decks or progress. They study daily, at a desk, with the keyboard.
- **Promise:** your Anki decks and progress, without Anki's UI. Free, open source, no account, data on your device.

**Goals for v1 (from the brief, not wider)**

- Import an Anki deck (`.apkg`) with its review progress.
- Review cards: show, flip, rate. FSRS scheduler, so intervals carry over.
- Add and edit simple cards (front and back).
- A list of your decks.
- Success: an Anki user imports a deck, reviews with the keyboard, and does not want to go back.

**Not in v1**

- Sync, add-ons, phone app, shared decks.
- Not a game: no streaks, mascots or confetti.
- Not a power tool: no settings maze. "Way too many options: note types, sort fields, tags, on and on."
- Not Anki's words: no "notes vs cards" up front. "Even just the card/note split is quite confusing."
- No accounts, ads, tracking or income code.

**Not in the brief, but the brand promises it:** "Export always possible." See question 2.

## 2. User journeys

### A. First run

| Step | User does | banki does |
|---|---|---|
| 1 | Opens banki | Shows Decks, empty: **No decks yet.** Two buttons. |
| 2 | Presses **Import from Anki** (or drops a file on any screen) | Opens Import with the drop zone and the one help line. |
| 3 | Drops `Norsk ord.apkg` | Shows progress: "Reading Norsk ord.apkg… 820 of 1,240 cards". **Cancel** stops and saves nothing. |
| 4 | Waits | Shows the result: "1,240 cards · 1,103 with review history · 38 images." |
| 5 | Presses **Study now** (Enter) | Opens Review for that deck. |
| 6 | Space, then 1–4, until no cards are left | Shows Done for today. |
| 7 | Presses **Back to decks** (Enter) | Shows Decks with the new deck and its counts. |

Why the result screen counts things: people fear loss. "Lost all progress to my anki deck today." The counts prove that the progress arrived.

### B. Daily session

1. Open banki → Decks. The line says "49 cards due today". The first deck with cards due has focus.
2. Enter → Review. Space shows the answer. 1–4 rates. The next card comes.
3. Last card → Done for today. Enter → Decks. Counts are updated.
4. If nothing is due anywhere, Decks says so in one calm line. No guilt copy. "Then the act of reviewing the Anki cards became a chore."

### C. Leave in the middle of a review

- Esc or × exits at once. No "are you sure?". Each rating is saved when the user makes it, so nothing can be lost.
- Decks then shows what is left ("25 due"). **Study** continues from there.
- Closing the window or tab is the same as Esc.

### D. Undo the last rating

- Z in Review brings the last card back, unrated, with its old schedule. Press Z again to go one more card back, to the start of this session.
- Undo also works on Done for today (it returns to the last card).
- Reason: reflex presses are common. "That button becomes a NOK, and I keep pressing it out of reflex."

### E. Add a card

1. N on Decks or Deck (or **Add card**) → the card editor opens on top. The deck picker shows the current deck.
2. Type Front, Tab, type Back.
3. Ctrl+Enter saves and closes. Ctrl+Shift+Enter saves and clears the fields for the next card _(new key)_.
4. Esc closes. If there is text, banki asks: "Discard this card?" _(new)_.
5. No deck yet: **Start a new deck** asks for a name first, then opens the editor.

Reason: "The entire process of adding cards is confusing and not immediately obvious." So: two fields, one screen, no note types.

### F. Edit a card

- From Review: E opens the editor on top of the review. Save or Esc returns to the same card, same side. The schedule does not change.
- From Deck: Enter on a row opens the editor.
- **Delete card** removes it and shows a toast with **Undo** _(new)_.
- A card that banki cannot edit (see section 5) opens read-only with one line that says why.

### G. Find a card in a deck

1. Decks → select a deck's name (or → key) → Deck.
2. `/` puts focus in "Search cards". The table filters as the user types, on front and back text.
3. Up/Down moves in the table. Enter opens the card. Esc clears the search, then a second Esc goes back to Decks.
4. No match: "No cards match 'huske'." _(new)_

### H. Export and backup (if question 2 is accepted)

1. Decks → ⋯ → **Back up everything** _(new)_ → the system save dialog → one file with all decks, progress and media.
2. Decks → ⋯ → **Restore from backup** _(new)_ → choose the file → confirm ("This replaces what is here now") → Decks.
3. In the browser, where the browser can clear storage, Decks shows one quiet line after the first import: "Your decks live in this browser. Keep a backup." _(new)_

### Going back, everywhere

| From | Back goes to | How |
|---|---|---|
| Review | Decks (or Deck, if started there) | Esc, ×, browser Back |
| Done for today | Decks | Enter, Esc, browser Back |
| Import | Decks | Esc, ← link, browser Back |
| Deck | Decks | Esc, ← link, browser Back |
| Card editor | The screen below it | Esc, **Cancel** |
| Any menu or dialog | Closes it only | Esc |

Each screen has its own address, so the browser Back button and a page reload work. Back never undoes a rating; only Z does.

### Keyboard paths

| Where | Keys |
|---|---|
| Everywhere | Ctrl+K command menu (go to a deck, import, add card) · `?` shortcut list |
| Decks | Up/Down move (Down with no focus: first row) · Enter study · S study (no row in focus: first deck with cards due) · → open deck · N add card · I import |
| Import result | Enter study now |
| Review | Space show answer, or Skip · 1–4 rate · Z undo · E edit · Esc exit |
| Deck | `/` search · Down from search to the first card · Up/Down · Enter edit · S study · N add card |
| Editor | Tab between fields · Ctrl+Enter save · Esc cancel |

`DESIGN.md` rule 5 says no key hints on the main screens. So the keys are listed in one place: ⋯ → **Keyboard shortcuts** (`?`).

### Errors

| Case | What the user sees |
|---|---|
| A `.csv`, `.tsv` or `.txt` file | The list screen, with the text and the first cards. Nothing is saved before **Add**. _(new)_ |
| Not an `.apkg` and not a list (a photo) | **This file isn't an Anki deck.** "Banki reads .apkg files exported from Anki." **Try another file** |
| A whole-collection file (`.colpkg`) | Imports like a deck package: every deck, with its progress. A card from a filtered deck comes in its home deck, with its real due date. _(new)_ |
| Broken or cut-off file | **Banki couldn't read this file.** "Export it from Anki again and try once more." _(new)_ Nothing is saved. |
| No scheduling in the file | The import succeeds. Result says "1,240 cards · no review history. All cards start as new." _(new)_ plus the Anki export help line. |
| Huge deck | Same progress line with a live count and **Cancel**. The app stays usable. The Deck table loads rows as the user scrolls. |
| Card types banki cannot show | The import succeeds. Result adds "23 cards banki can't show yet. They are kept and will come back in an export." _(new)_ See question 1. |
| Media missing from the file | Result adds "3 images were missing from the file." _(new)_ The cards still import. "Missing images when importing deck" is a known Anki pain. |
| Deck already imported | Dialog: "Norsk ord is already here." **Update it** · **Keep both** · **Cancel** _(new)_ |
| Storage full | **banki ran out of room.** One line on what to free up. Nothing half-saved. A failed save or rating shows the same line as a toast. _(new)_ |
| Storage blocked | **banki can't use storage here.** One line on allowing site data. _(new)_ |
| Failure during save of a rating or card | A toast with **Try again**. The card stays on screen. |

## 3. Screen inventory

Six screens from the brief, one overlay menu, one shortcut list. No settings page (question 6).

### 3.1 Decks (home)

| State | Shows | Actions → where |
|---|---|---|
| Empty (first run) | A drawing, **No decks yet.**, "Bring your Anki decks over, progress and all." | **Import from Anki** → Import · **Start a new deck** → name dialog → card editor |
| Loading | The frame, no rows. No spinner if it takes less than a moment. | none |
| Normal | **Decks**, "49 cards due today", one row per deck: cover drawing, emoji, name, "37 due · 10 new", **Study** | **Study** → Review · deck name → Deck · **Import deck** → Import · **New deck** → name dialog · top ⋯ → menu (3.7) |
| Nothing due | Same rows; the line says "Nothing due today." _(new)_; rows say "Nothing due · 5 new" | Same. **Study** on a row with new cards starts those. |
| Error (store will not open) | **Banki couldn't open your decks.** and **Restore from backup** _(new)_ | → restore flow |

### 3.2 Review

| State | Shows | Actions → where |
|---|---|---|
| Front | The deck's drawing strip with the sun on its path (progress), emoji, deck name, ×, the card front, **Show answer** | Space → Back state · Esc/× → where the user came from · E → editor · Z → last card |
| Back | Front stays, the answer below it, four rate buttons with the next interval (Again 1m · Hard 6m · Good 10m · Easy 4d) | 1–4 → next card, or Done for today · E · Z · Esc |
| With media | Images in the card. Audio as one small play button (R to replay _(new)_). | same |
| Cannot show | The card's plain text and one line: "Banki can't show this card type yet." _(new)_ **Skip** | Skip → next card; no rating is saved |
| Nothing to study | Never shown. **Study** on such a deck goes to Done for today. | |

- Cards left: `DESIGN.md` says the sun path, not "12 of 47". `PROGRESS.md` says the screen must show cards left. Decision (owner, 2026-12-18): the sun path shows progress, and "35 left" sits in muted text after the deck name.
- The interval under each button answers "what does 'good' mean?" from the forum.

### 3.3 Done for today

| State | Shows | Actions → where |
|---|---|---|
| Done | The sun sets. **Done for today.** "47 cards in 14 minutes." | **Back to decks** (Enter) → Decks · **Study 10 more** → Review with 10 new cards · Z → last card |
| No more new cards | Same, without **Study 10 more** | **Back to decks** |
| Other decks due | Same, plus a quiet line: "World capitals has 12 due." _(new)_ **Study it** | → Review of that deck |

### 3.4 Import

| State | Shows | Actions → where |
|---|---|---|
| Ready | **Import from Anki**, the drop zone, the Anki export help line | Drop or **choose a file** → Working · Esc/← → Decks |
| Working | "Reading Norsk ord.apkg… 820 of 1,240 cards" and a bar | **Cancel** → Ready, nothing saved |
| Result | **Imported Norsk ord.** and the counts, plus any notes (no history, cannot show, missing media) | **Study now** (Enter) → Review · **Back to decks** → Decks |
| Error | **This file isn't an Anki deck.** (or the broken-file text) | **Try another file** → Ready |
| Already here | The Update / Keep both / Cancel dialog | Update or Keep both → Working · Cancel → Ready |

A file with more than one deck imports them all; the result lists each deck by name.

### 3.5 Deck (list of cards)

| State | Shows | Actions → where |
|---|---|---|
| Normal | ← Decks, **Norsk ord**, "1,240 cards · 37 due", search, table: Front · Back · Next review ("today", "in 3 days", "new") | **Study** → Review · **Add card** → editor · row → editor · ⋯ → **Rename**, **Change cover**, **New cards a day**, **Delete deck** |
| Empty deck | "No cards yet." _(new)_ **Add card** | → editor |
| Loading | Title at once, rows as they come | |
| No search match | "No cards match 'huske'." | Esc clears |
| Delete deck | Dialog: "Delete Norsk ord?" with "Its 1,240 cards go too." in the body _(new)_ **Delete** · **Cancel**. Then a toast with **Undo**. | → Decks |

### 3.6 Add / edit card (opens on top of Decks, Deck or Review)

| State | Shows | Actions → where |
|---|---|---|
| Add | **Add card**, deck picker, **Front**, **Back** | **Save** (Ctrl+Enter) → closes · **Save and add another** → clears, stays · **Cancel** (Esc) |
| Edit | **Edit card**, same fields, "Last seen 2 days ago · next review in 5 days", **Delete card** | Save → back to the same place |
| Not valid | Front or Back empty: Save is off; a line under the empty field | |
| Read-only | For card types banki cannot edit: the text, no fields, one line why | **Close** |
| Unsaved text | "Discard this card?" **Discard** · **Keep editing** | |

### 3.7 The ⋯ menus

| Menu | Items |
|---|---|
| Top ⋯ on Decks | **Back up everything** · **Restore from backup** · **Light / Dark / System** · **Keyboard shortcuts** · **About banki** (version, licence, source link) |
| ⋯ on Deck | **Rename** · **Change cover** (drawing and emoji) · **New cards a day** (question 3) · **Delete deck** |

No settings page. "Just don't open the Deck Settings and it will work fine out of the box" — so banki has none to open.

## 4. Flow map

```mermaid
flowchart TD
    Start([Open banki]) --> Decks
    Decks -- "Import deck / I / drop a file" --> Import
    Import -- "file ok" --> Working[Import: working]
    Import -- "bad file" --> ImpErr[Import: error]
    ImpErr -- "Try another file" --> Import
    Working -- "Cancel" --> Import
    Working -- "done" --> Result[Import: result]
    Result -- "Study now" --> Review
    Result -- "Back to decks" --> Decks
    Import -- "Esc" --> Decks
    Decks -- "Study / Enter" --> Review
    Decks -- "deck name" --> Deck
    Decks -- "New deck" --> Name[Name dialog] --> Editor
    Decks -- "top menu" --> Menu[Backup, restore, theme, shortcuts, about]
    Menu --> Decks
    Deck -- "Study / S" --> Review
    Deck -- "Add card / N, or a row" --> Editor[Add / edit card]
    Deck -- "Esc" --> Decks
    Deck -- "Delete deck" --> Decks
    Review -- "Space" --> Answer[Review: answer shown]
    Answer -- "1-4, cards left" --> Review
    Answer -- "1-4, last card" --> Done[Done for today]
    Review -- "Z undo" --> Answer
    Review -- "E" --> Editor
    Answer -- "E" --> Editor
    Editor -- "Save / Esc" --> Back([The screen below])
    Review -- "Esc" --> Decks
    Answer -- "Esc" --> Decks
    Done -- "Back to decks" --> Decks
    Done -- "Study 10 more" --> Review
    Done -- "Z undo" --> Answer
```

## 5. Import details that change the UX

Rule: banki never drops data without a message. What it cannot show, it keeps and counts.

| Anki data | banki keeps | User sees |
|---|---|---|
| Notes and their fields | All fields, as they are | Front and Back for simple cards |
| Cards | One banki card per Anki card | Rows in Deck |
| Scheduling (due, interval, reviews, lapses) | Yes, mapped to FSRS | "Next review: in 3 days" stays true after the move |
| Review log | Every entry | "1,103 with review history" |
| Media | Images and audio, stored on the device | Images in cards, a play button for audio |
| Deck tree (`Parent::Child`) | Yes | See question 4 |
| Card templates and styling | Kept, not run | Used only to work out front and back |
| Tags, flags | Kept | Tags in the card editor and as a filter; a flag is a star (ADR 0011) |
| Suspended cards | Kept, stay out of review | "paused" in the Next review column _(new)_ |
| Deck options, add-on data | Not imported | Nothing. banki has its own defaults. |

**Card types**

| Type | v1 |
|---|---|
| Basic (front and back) | Show and edit |
| Basic and reversed | Show both cards; an edit changes both, with one line that says so |
| Cloze | Question 1 |
| Type in the answer | Show as a normal card (no typing) |
| Maths (MathJax, and LaTeX that is only maths) | Show (`docs/adr/0007-maths.md`) |
| Image occlusion | Show, make, edit and export (`docs/adr/0009-image-occlusion.md`) |
| Cards with scripts, LaTeX documents, text-to-speech | Kept, counted, not shown. Scripts never run. |

**Checked 2026-12-18: see `docs/research-apkg.md` for the facts and sources.** Technical calls from it (lead): read both `anki21b` (zstd) and older files; keep FSRS stability and difficulty when the file has them, else replay the review log with ts-fsrs; pin FSRS-6; use default weights unless the file has deck presets.

**Original list (now checked)**

- `.apkg` is a zip with a SQLite file (`collection.anki2` or `collection.anki21`) and a `media` map plus numbered media files.
- Newer Anki exports use `collection.anki21b`, zstd-compressed, with a changed media map, unless the user ticks the "older versions" option. If true, banki must read both, because the new one is Anki's default.
- Fields in one note are joined by the `0x1f` character; audio shows up as `[sound:file.mp3]` in a field.
- How `cards.due` is counted for each card state (days from the collection's creation day, or a timestamp for cards in learning).
- Recent Anki versions store FSRS stability and difficulty per card (in `cards.data`). If true, use them; if not there, replay the review log through FSRS. This is the open item in `PRODUCT.md` ("whether review history maps cleanly to FSRS").
- How an Anki re-import matches notes (by note GUID?), so "Update it" can do the same.
- Where the "Include scheduling information" tick shows in the file (cards reset to new, empty review log?).

**Technical calls made by the lead (no owner decision needed)**

- Import runs off the main thread and is all-or-nothing: Cancel or an error leaves no half deck.
- Imported HTML is cleaned; scripts and remote content never load. Offline stays offline.
- Each rating is written at once, with the card's state before it, so undo and a crash are both safe.
- Screens have hash addresses (`#/deck/…`), so Back, reload and `file://` all work.
- FSRS runs with its default settings. No per-deck scheduler options in v1.
- In the browser, banki asks for persistent storage at the first import.
- Ctrl+K uses cmdk, toasts use sonner, the narrow-window menus use vaul (already in the stack).

## 6. Desktop and narrow window

| Part | Desktop (wide) | Narrow window |
|---|---|---|
| Decks | Rows with cover drawing, counts and **Study** in one line | Stacked: drawing on top, name and counts below, the whole row starts Study |
| Review | Wide drawing strip, card in the centre with room around it, four buttons in a row | Short strip, card fills the width, buttons stay in one row at the bottom edge |
| Deck table | Three columns | One column: front, with back and next review under it |
| Card editor | Dialog in the centre | Full-height sheet from the bottom |
| ⋯ menus | Popover at the button | Sheet from the bottom |
| Import | Big drop zone | **Choose a file** button first; drop still works |
| Keys | All of them; Ctrl+K | Same keys if a keyboard is there; every action also has a 44px target |

## 7. Open questions for the owner

Owner answers are marked **Decided** with the date.

| # | Question | Options | Pick |
|---|---|---|---|
| 1 | Cards that are not plain front/back (cloze most of all): what does v1 do? | A. Keep them, count them, do not show them. B. Show cloze cards read-only; keep and count the rest. C. Full cloze, with editing. | **B.** Many real decks use cloze. A hides a big part of a deck; C widens "simple cards". **Decided: B (owner, 2026-12-18).** |
| 2 | Is backup in v1? The brief's list does not have it; the brand says "export always". | A. Not in v1. B. One backup file of everything, plus restore. C. B and `.apkg` export back to Anki. | **B** in v1, C next. "Without Anki import and export, a new tool simply seems to be a dead end to me." **Decided: B now, C next (owner, 2026-12-18).** |
| 3 | New cards a day. A fresh deck of 1,240 cards needs a limit. | A. Fixed at 10 for all decks, no control. B. One number per deck in the ⋯ menu, starts at 10. C. Take over Anki's deck options. | **B.** One number is not a maze. C brings Anki's settings back. **Decided: B (owner, 2026-12-18).** |
| 4 | Sub-decks from Anki (`Parent::Child`). | A. Flat list, names like "Norsk / Verb". B. One nested list; study a parent to study all its children. | **B**, with import only: no drag-and-drop tree editing in v1. **Decided: B (owner, 2026-12-18).** |
| 5 | A big backlog after import or a week away (say 600 due). | A. Show the true number, study as long as you like. B. Cut the day into sessions ("Done for now", then "Keep going"). C. A hidden daily cap. | **A** for v1. It is honest and needs no made-up limit. Esc is always safe. Look at B after real use: "Seeing a massive, unending wall of cards causes many users to give up." **Decided: A (owner, 2026-12-18).** |
| 6 | Settings. | A. No settings page; theme, backup and shortcuts live in the ⋯ menu. B. A small settings page. | **A.** "A simplified interface for users who primarily want to study." **Decided: A (owner, 2026-12-18).** |
| 7 | One Anki note can make two cards (front→back, back→front). | A. Call each a card; never say "note"; editing one edits both. B. Show notes. | **Decided: A (owner, 2026-12-18).** |
| 8 | Import a deck that is already here: what does **Update it** do? | A. Take card text from the file; keep the newer progress of each card. B. Replace everything with the file. | **Decided: A (owner, 2026-12-18).** |
| 9 | Cover drawings for imported decks. | A. A small built-in set; each new deck gets one; change it in ⋯. B. No drawing until the user picks. | **Decided: A (owner, 2026-12-18).** |
| 10 | New wording marked _(new)_. | A. Approve it in the screen designs. B. Approve it as a list now. | **Decided: A (owner, 2026-12-18).** |
| 11 | "More artistic" review on desktop. | A. On wide windows the deck's drawing fills the window behind the review panel; narrow windows keep the strip. B. Strip only. | **Decided: A (owner, 2026-12-18).** |
| 12 | Top ⋯ menu felt squished. | A. Sidebar on wide windows, top bar on narrow: Decks, Import, Backup, theme, shortcuts. B. Top bar everywhere. | **Decided: A (owner, 2026-12-18).** Replaces the top ⋯ menu from question 6. Deck rows get a pencil **Edit** (opens Deck); deck options stay in the Deck page's ⋯. |
| 13 | Cream pages felt blank. | A. Drawn landscape band on Decks and Deck. B. Teal sidebar. C. Both. | **Decided: C (owner, 2026-12-18).** |
| 14 | Import from the web. | A. v1: "Find shared decks" link to AnkiWeb; download, then drop. B. Paste a deck link. C. Built-in deck browser. | **Decided: A in v1, B after v1 (owner, 2026-12-18).** |
| 15 | Deck list on Decks. | A. Big tiles with a painting each. B. A plain list. | **Decided: B, rows show the emoji only; the painting lives on the deck page and in review (owner, 2026-12-18).** |
| 16 | Editing a deck from the list. | A. ⋯ menu per row. B. Pencil **Edit** button that opens the deck page. | **Decided: B (owner, 2026-12-18).** Rename, cover, new cards a day and delete live in the deck page's ⋯. |
| 17 | Review on phones and for new users: undo and edit. | A. Keys only (Z, E). B. Visible Undo button after a rating and an Edit pencil in the review header, plus the keys. | **Decided: B (owner approved the critique fixes, 2026-12-18).** The undo toast names what it undid. |
| 18 | Import page. | A. Deck picture with text. B. A large drop zone with a small drawing, "Drop your Anki deck (.apkg)", **Choose a file**; Anki export help behind a link. | **Decided: B (owner, 2026-12-18).** The result screen is a calm arrival on the deck's scene: big counts, "Due dates and review history kept for N cards", **Study now**. |
