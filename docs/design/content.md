# Content

Real text and sample data per screen. No placeholder copy.

## Sample data

| Deck | Cards | Due today | New today |
|---|---|---|---|
| Norsk ord | 1,240 | 37 | 10 |
| World capitals | 197 | 12 | 0 |
| Go stdlib | 86 | 0 | 5 |

Sample cards (Norsk ord):

| Front | Back |
|---|---|
| huske | to remember |
| kanskje | maybe |
| selvfølgelig | of course |
| å glede seg til | to look forward to |
| vanskelig | difficult |

Sample cards with maths (deck "Maths", `maths.apkg`):

| Front | Back |
|---|---|
| Area of a circle with radius \(r\)? | \(A = \pi r^2\) |
| Expand \((a+b)^6\) | \[(a+b)^6 = a^6 + 6a^5b + ... + b^6\] |
| Euler: \(e^{i\pi} + {{c1::1}} = {{c2::0}}\) (cloze) | Five constants |
| Water from hydrogen and oxygen? | \(\ce{2H2 + O2 -> 2H2O}\) |
| A minus sign from another system | \(\unicode{x2212}\) (banki cannot draw `\unicode`) |

## 1. Decks (home)
- Title: **Decks**
- Line: **49 due today** (with new cards: "49 due today · 10 new"). Nothing due but new cards: "10 new cards ready". Nothing at all: "Nothing to study today." New counts are what Study gives today (the daily limit applies).
- Each row: deck name · "37 due · 10 new" · play button **Study**. Tap the row to open the deck. A deck with nothing due and no new cards today gets a quiet (grey) **Study**; it still works and leads to Done.
- A deck with nothing due but new cards: "5 new". With no new cards either: "Nothing due"
- Sub-decks (new): rows below their parent, indented, with their own part of the name ("Verb", not "Norsk::Verb"). A parent row has a chevron that opens and closes its sub-decks, and its counts include them. The chevron label comes from the browser library: "Expand" · "Collapse".
- Actions: **Import deck** · **New deck**
- Empty state (first run): **No decks yet.** "Bring your Anki decks over, progress and all." Buttons: **Import from Anki** · **Start a new deck**

## 2. Review
- Top: deck emoji, deck name "Norsk ord" · "35 left" (muted) · **Edit card** (E) · **Exit** (Esc)
- Front: **huske**
- Before flip: **Show answer** (Space)
- After flip: front stays, back shows: **to remember**
- Rate buttons, with when you'll see it next:
  - **Again** · 1m · key 1
  - **Hard** · 6m · key 2
  - **Good** · 10m · key 3
  - **Easy** · 4d · key 4
- Under the rate buttons, after the flip: **I know this already** · key K. Undo says "huske is back."
- Small actions: **Edit card** (E) · **Undo** (Z)
- The intervals are the real ones from the scheduler (see section 9).

## 3. Done for today
- Title: **Done for today.**
- Line: "47 cards in 14 minutes."
- Buttons: **Back to decks** · **Study 10 more**

## 4. Import
- Title: **Import from Anki**
- Drop zone: "Drop your Anki file here, or **choose a file**."
- Help line: "In Anki: File → Export → Anki Deck Package. Tick 'Include scheduling information' to keep your progress."
- While working: "Reading Norsk ord.apkg… 820 of 1,240 cards"
- Result: **Imported Norsk ord.** "1,240 cards · 1,103 with review history · 38 images." Buttons: **Study now** · **Back to decks**
- Error: **This file isn't an Anki deck.** "Banki reads .apkg files exported from Anki." Button: **Try another file**
- Drop zone (as built): "Drop your Anki file here" (on a phone or touch screen: "Add an Anki deck") · **Choose a file** · "How do I export from Anki?" (opens the help line above) · "Find shared decks" (AnkiWeb) _(new)_
- Working (as built): "Reading Norsk ord.apkg… 820 of 1,240 cards" (media step: "files"), then "Preparing Norsk ord.apkg… 820 of 1,240 cards", then "Saving Norsk ord.apkg…" with a disabled **Saving…** in place of **Cancel** _(new)_. After the write starts, nothing can stop it.
- Result (as built): **Norsk ord is in.** then "1,240 cards · progress kept". Several decks: **3 decks are in.** and one line each, "Norsk › Verb · 3 cards", then "Progress kept" when there was history. A taken name shows as **Norsk ord (2) is in.** Update: **Norsk ord updated.** with the three counts and "Your progress stays." Everything is centred. The nav keeps **Import** marked.
- Result with no history: "1,240 cards · all new" and one link, **Keep your progress next time** (to the Anki export help). The same with several decks, under their lines.
- Result notes: "23 cards banki can't show yet. They are kept and will come back in an export." · "3 images were missing from the file." (one: "1 image was missing from the file.") · "2 sounds were missing from the file." (one: "1 sound was missing from the file.") _(new)_
- Errors (as built), each with **Try another file**:
  - Not an Anki file: **This file isn't an Anki deck.** "banki reads .apkg and .colpkg files from Anki."
  - Broken or cut off: **banki couldn't read this file.** "Export it from Anki again and try once more." A fault inside banki shows **Something went wrong in banki.** "Your file is fine. Reload the page and try again."
  - Too big: **This deck is too big for banki.** "Split it into smaller decks in Anki and export them one by one." _(new)_
  - Old scheduler: **This deck uses Anki's old scheduler.** "In Anki, upgrade the scheduler, then export the deck again." _(new)_
  - Out of room: **banki ran out of room.** "Free some space on this device and try again. Nothing was saved." _(new)_
  - Storage blocked: **banki can't use storage here.** "Allow this site to store data in your browser settings, then try again." _(new)_ A failed save or rating shows the same two storage lines (out of room, blocked) as its toast, in place of the usual one.
  - Already here (dialog): **Norsk ord is already here.** Under it: "**Update it** keeps your progress. **Keep both** adds a copy." One 50/50 row: **Keep both** · **Update it**; close the sheet to cancel. On a phone it is a bottom sheet. _(new)_
  - Check before the cards go in a deck that is here _(new)_: the deck's emoji and name, **New** 42, **Changed** 120 (old text crossed out; when the words are the same: "Sound or picture", "Formatting" or "Hidden field") and **Progress** 46 (the file's is newer), each with its cards, **37 more**, "24 the same". Buttons **Cancel** · **Add 42 cards** ("Change 166 cards", "Add 42, change 166"). With nothing: "Nothing new." and **Back**.
  - Result after it: **Norsk ord updated.** with the counts "new", "changed", "the same" (none of 0) and "Your progress stays." _(new)_
  - Result note after **Update it**, when some cards were skipped: "2 cards were left alone: the card type is not the same as in banki." (one: "1 card was left alone ...") _(new)_

## 5. Deck
- Title: **Norsk ord** · "1,240 cards · 37 due"
- Search: "Search cards"
- Table: Front · Back · Next review ("today", "in 3 days", "new", "paused" for a paused card _(new)_)
- Actions: **Study** · **Add card** · **Rename** · **Delete deck**

## 6. Add / edit card
- Title: **Add card** (or **Edit card**)
- Deck picker: "Norsk ord"
- Fields: **Front** · **Back**
- Buttons: **Save** (Ctrl+Enter) · **Save and add another** · **Cancel**
- Edit only: **Delete** · "Last seen 2 days ago · next review in 5 days"

## 6. App shell (new)

All strings below are new. They were not in the design flow.

- Memory fallback notice on Decks (a full-width bar with an info icon): "Decks aren't saved in this window. They're gone when you close it."
- Store error on Decks: **banki couldn't open your decks.** Button **Try again** (reloads), then **Restore from backup** when a backup can still be read in. _(new)_
- Nothing due line (only after decks load): "Nothing due today."
- New deck dialog: title **New deck**, field **Name**, buttons **Cancel** · **Create**
- Theme button (cycles): **System theme** · **Light theme** · **Dark theme**
- Backup dialog (as built): title **Backup**, a small drawing, then the state line (below). Buttons **Back up everything** · **Restore from backup**. File name: `banki-backup-2026-12-18.banki`
- Placeholder screens (until built): "Not built yet." Link **Back to decks**
- Sidebar, wide windows: **Shortcuts** with the key **?** (screen readers: "Keyboard shortcuts"). In the Review header it is an icon. Shortcuts dialog: the button **All shortcuts** _(new)_; between two ways to do a thing: "or". Everywhere: ? This list. Decks: Up / Down Move · Enter Open deck · S Study _(new)_ (with no row in focus: the first deck with cards due, else the first with new cards) · → Open deck, or its sub-decks _(new)_ · ← Close the sub-decks _(new)_ · I Import

## 7. Deck options (new)

All strings below are new.

- Deck button: **Deck menu**. Items: **New sub-deck** · **Move deck** _(new, see section 16)_ · **Rename** · **Change cover** · **New cards a day** · **Type and read aloud** _(new, see section 21)_ · **Export to Anki** _(new)_ · **Delete deck**
- Rename dialog: title **Rename deck**, field **Name**, buttons **Cancel** · **Save**
- Cover dialog: title **Change cover**, groups **Drawing** (Sun · Mist · Peach) and **Emoji** (Norway · World · Hamster · Books · Brain · Guitar · Noodles · Telescope), buttons **Cancel** · **Save**
- New cards a day dialog: title is the deck name, field **New cards a day**, buttons **Cancel** · **Save**
- Delete dialog: title **Delete Norsk ord?**, body "Its 1,240 cards go too." ("Its 1 card goes too."). A deck with sub-decks: "Its 6 cards go too, and its sub-decks." _(new)_ A deck with no cards has no body, or "Its sub-decks go too.", buttons **Cancel** · **Delete**
- Toast after delete: "Deleted Norsk ord." Button **Undo**
- Save error toast: "banki couldn't save that." Undo error toast: "banki couldn't bring it back."
- Deck route placeholder, deck missing: **That deck isn't here.** Link **Back to decks**

## 8. Deck screen and card editor (new)

All strings below are new. They were not in the design flow.

- Back link: **Decks**. Line under the name: "5 cards · 0 due"
- Search placeholder: **Search cards**. Clear button label: **Clear search**
- Empty deck: **No cards yet.** Button **Add card**
- No match: **No cards match ‘glemme’.** Button **Clear search**
- Count under the table, only while a search filters it: "5 of 1,240 cards" (cards found, then all cards in the deck)
- Next review column: **new** · **today** · **in 1 day** · **in 3 days**
- Editor: titles **Add card** · **Edit card**. Fields **Deck** (add only, the current deck is chosen) · **Front** · **Back**. Buttons **Save** · **Save and add another** · **Cancel**. Edit only: **Delete**
- Empty field: "Write something on the front." · "Write something on the back." It shows after you leave the empty field or try to save. _(new)_
- A card with formatting shows its tags. Under the field: "Keep the <…> marks to keep the formatting." Images between its words show under the field. _(new)_
- Edit only, and the read-only sheet: **Pause** / **Unpause**, in the action bar. Toasts "Card paused." / "Card unpaused." with **Undo**. Errors: "banki couldn't pause the card." · "banki couldn't unpause the card." _(new)_
- Paused chip on the deck page, only when there are paused cards: "Paused · 12". It shows only those cards. With it on: **Unpause all 12** (one card: **Unpause 1 card**). Toast "12 cards unpaused." ("1 card unpaused.") with **Undo**. Errors: "banki couldn't unpause the cards." · "banki couldn't pause the cards." _(new)_
- Edit note: "New card, not seen yet." · "Due today." · "Next review in 5 days." · "Next review in 1 day." · "Paused, so it stays out of review." _(new)_
- Close with unsaved changes: **Discard this card?** (add) · **Discard your changes?** (edit). Buttons **Keep editing** (main) · **Discard** (danger)
- A side with formatting shows under its source as the card shows it. No words on screen; for screen readers "Front as the card shows it" · "Back as the card shows it". _(new)_
- Card editor, a card with a partner (two-way note): "Both cards change when you save." With three or more: "All 3 cards change when you save.", with the number of cards that change. _(new)_
- Card editor, read-only (opens from the pencil on a cloze card, or from a card row of a type banki cannot show): sheet title "Card", the text, no fields, one line why and **Close**. _(new)_
  - Cloze: "banki can't edit cloze cards yet."
  - Other types: "banki can't edit this card type yet."
- A card side shows the words of the deck's own card template around the fields, as plain text ("Capital of Norway?"). The words are the deck's, not banki's. _(new)_
- Card editor, a side with words and one field: the text box holds the field only.
- Card editor, a side that is not one plain field (two fields, or a field its template changes): no text box for that side, the text the card shows, and "banki can't edit this side yet." under it. The other side stays editable. _(new)_
- Toasts: "Card saved." · "Card deleted." with **Undo**
- Toast errors: "banki couldn't save the card." · "banki couldn't delete the card." · "banki couldn't bring the card back."
- Shortcuts dialog, Deck: / Search cards · N Add card · S Study · Ctrl+A Select all cards · M / Del Move or delete selected · Esc Clear, then back · Space / Shift+↓ Select cards. Decks, also: N Add card to the deck in focus. Card editor: Ctrl+Enter Save · Ctrl+Shift+Enter Save and add another · Esc Close

## 9. Review and Done (new)

All strings below are new. They were not in the design flow.

- Interval under a rate button: `1m` · `10m` · `3h` · `4d` · `2mo` · `1.5y`. Under a minute shows `1m`.
- Muted count after the deck name: "35 left" (this run, the current card too)
- Key hints on desktop only: **Space** on Show answer and Skip, **1** to **4** on the rate buttons
- Toast after Undo: "Undid Good on huske." (rating, then the card's front as plain text, cut to 40 characters) · "That card is gone, so nothing was brought back." when the card was deleted since
- On a phone, Review shows toasts at the top, so they never cover the rate buttons
- Done after only Skips (no card rated): title **Nothing to review here.** _(new)_, no line, no Study 10 more. **Back to decks** stays.
- Done for today: the title names the deck ("Verb is done for today."), then one line: the count line and, after it on the same line, "Next card due tomorrow." · "Next card due at 14:30." · "Next card due in 3 days." (none when no card will come). New cards that wait come tomorrow.
- Done for today line: "47 cards in 14 minutes." · "1 card in 1 minute." Each card counts once, even when it came back in the run. The time is the sum of the answer times, each capped at 60 seconds, and at least 1 minute. No line when no card was rated.
- "35 left" counts the answers still to give, so a card that comes back (Again, or a learning step) counts again.
- New cards a day counts only banki's own answers. Anki answers from before an import do not use up today's limit.
- Study ahead: a secondary button **Review tomorrow's cards** ("Review tomorrow's card" for one). It shows when the deck has reviews due tomorrow and nothing for today. Done has 3 buttons at most. _(new)_
- Another deck has cards: a **Study World capitals next** button (primary; **Back to decks** moves to second place)
- Button **Study 10 more** only when the deck has new cards left. It adds the next 10 new cards, past the daily limit.
- Cloze card: one sentence. The front has a blank (a pill with "•••", or the hint when the note has one). The back shows the answer in the accent colour, then the note's extra fields (the ones the answer side of the note type shows). Other numbers in the sentence stay as text. Rating works as for any card.
- Card type banki cannot show (image occlusion, scripts, LaTeX that needs more than maths, text to speech, a blank front, a template banki cannot read): the card's plain text, then "banki can't show this card type yet." and **Skip**, in the size and place of Show answer, in the secondary style. Space is Skip too. The pencil is off. _(new)_
- A card picture with no text of its own is read out as "Picture" (screen readers only). _(new)_
- Image the deck does not hold: a small muted box with an image-off icon and "Image missing: house.png" (the image's alt text, else its file name) _(new)_
- Toast errors: "banki couldn't start the review." · "banki couldn't save that rating." · "banki couldn't skip that card." · "banki couldn't take that back." · "banki couldn't read the card."
- Sound in a card: one small play button, label "Play huske.wav". R plays the sound of the answer when it is shown and has one, else the question's. A new sound stops the one before. It plays by itself when its side shows, unless the deck says no (**Play sound automatically**), and then a failure gives no toast. A sound ends with its card: on the next card, after a rating, on leaving. Toasts: "banki can't find that sound in the deck." · "Your browser blocked the sound. Press play again." · "banki can't play that kind of sound file." · "banki couldn't play that sound." _(new)_
- Shortcuts dialog, Review: Space Show answer, or Skip · 1–4 Rate · Z Undo · E Edit card · R Play again · Esc Leave. Done for today: Enter Back to decks · Z Undo · Esc Back to decks

## 10. Command menu and keys (new)

All strings below are new.

- Ctrl+K opens the command menu. A centre dialog on wide windows, a sheet on phones. Name for screen readers: **Command menu**. Field placeholder: "Find a card or a deck". Empty result: "Nothing found."
- Groups: **Go to a deck** (one row per deck, emoji and name) · **Do** · **Cards** _(new)_
- Cards rows, from 2 characters, 5 at most: front, back (quiet), deck name. Sample: "huske" · "to remember" · "Norsk ord". _(new)_
- Do rows: **Import from Anki** · **Back up** (opens the Backup sheet) _(new)_ · **Export Norsk ord to Anki** (the deck you are on, or the deck with focus on Decks; none otherwise) _(new)_ · **Add card to Norsk ord** (the deck you are on, or the deck with focus on Decks, else the first deck; none with no decks) · **Change theme** (note: the current one, System, Light or Dark) · **Keyboard shortcuts**
- Shortcuts dialog adds: Everywhere: Ctrl+K Command menu. Deck: Up / Down Move · Enter Edit card. Card editor: Tab Next field. Import: Enter Study now, after an import · Esc Stop, or back to decks.
- Each screen names its keys next to its handlers, and the list is built from them.
- `?` and Ctrl+K work on every screen, Review and Done too. Ctrl+K also works while you type in a field. No other key does.

## 11. Backup and restore (new)

All strings below are new.

- Backup state line, under the drawing: "No backup yet. A backup is one file with all your decks." or "Last backup: 18 Dec, 14:02." (local time) _(new)_. A restore does not change it. After a change, or 200 ratings: "Changes since your last backup." under it.
- **About banki** moved out of the Backup dialog to the nav foot (an info icon on phones), next to theme and keys.
- After a backup: toast "Backup saved." After a restore: toast "Backup restored." and Decks opens.
- Failed backup: toast "banki couldn't make the backup." with **Try again** (a full or blocked disk shows its storage line instead).
- Restore confirm: title **Restore from backup?**, "This replaces what is here now." Buttons **Cancel** · **Restore** (**Restoring…** while it works)
- Restore errors, one line each, in the Backup dialog:
  - Not a banki backup: "This is not a banki backup."
  - Newer banki: "This backup is from a newer banki. Update banki to restore it."
  - Broken: "This backup file is broken. Nothing was changed."
  - Out of room: "banki ran out of room." · Storage blocked: "banki can't use storage here."
  - Any other: "banki couldn't restore that backup."
- Export (new): **Export to Anki** in the deck menu, and **Export Norsk ord to Anki** in Ctrl+K. It downloads `<deck name>.apkg` (the deck with its sub-decks) at once, then the toast "Exported Norsk ord."
  - Failed: toast "banki couldn't export that deck." with **Try again**. Deck gone: "This deck is gone. Nothing was exported."
- Decks, after the first import and until the first backup (browser storage only): "Your decks live in this browser. Keep a backup." (a notice box, same as the memory notice)
- Nav: a small dot on **Backup** when there are decks and no backup holds them (none yet, data changed since, or 200 ratings since). Screen reader: "Backup, not saved yet"; the dot itself says "Changes not backed up".

## 12. Review fixes (new)

- Deck sub-line: "143 cards · 143 new", "143 cards · 3 due · 10 new" or "143 cards · all done for today". New is what Study gives today. The deck list says "Nothing due" when a row has nothing.
- Deck card rows on a phone: no tag for a new card; tags "due", "learning", "paused", or "in 3 days". A back that starts with the front shows only the rest.
- A new import whose top deck has the name of another deck: named "Norsk (2)", "Norsk (3)", like **Keep both**.
- A deck with sub-decks, closed: "2 sub-decks" in its counts line. The chevron button is on the right, before Study.
- Import result, any file: inside the app frame (top bar and tabs stay). The deck's emoji, the title, one line, the buttons. With no history, the one link **Keep your progress next time**.
- A file that is not a backup: the error shows at once ("This is not a banki backup."), before any question.
- About: the version is the one in `package.json`. Text: "Anki decks and progress, free and open source. No account: your data stays on your device."
- About: on the web the link **Licences of code and fonts** under the rows, on the phone the row **Licences** with the link **Code and fonts**. It opens the licence texts: on the web the file `licences.txt` in a new window, on the phone the page **Licences**. The file starts with "banki ships code and fonts of other people. Their licences follow." A package with no licence file has the line "This package has no licence file." A debug build of the phone app shows "This build has no licence texts."

## 13. Install and offline (new)

All strings below are new.

- About: button **Install banki**, next to **Close**, only when the browser offers it. The same row in Ctrl+K, under **Do**.
- About on an iPhone or iPad in the browser: "To install: tap Share, then Add to Home Screen. Install first, then import." in place of the intro text. The Home Screen app does not see the decks in Safari.
- A new version is on the device: toast "New version ready." with **Reload**. It stays until you use it, above the tab bar on a phone (beside the sidebar: the bottom right), and hides while a sheet or dialog is open. No toast during a review or in the card editor.

## 15. Big collections (new)

All strings below are new.

- Import result with more than 3 decks: the first 3, one line each (name, then "3 cards"), then **and 28 more**.
- Import result when banki can show no card of the file: title, then "2 cards banki can't show yet. An export keeps them." ("1 card banki can't show yet. An export keeps it.") and one button, **Back to decks** (main). No **Study now**.
- Deck sub-line, when the deck has cards banki cannot show: "… · 2 banki can't show". "All done for today" shows only when the deck has a card that banki can show.
- Done, for a deck with no card that banki can show: **Nothing to review here.**
- Counts have a comma: "1,147 left", "1,147 due".

## 14. A second tab and other decks (new)

All strings below are new.

- Another tab has the decks (the whole Decks screen, same layout as "banki couldn't open your decks."): **banki is open in another tab.** Button **Try again**. Every address shows this screen.
- Old decks in this browser that are not in the list (a note under the deck list): "Some of your decks are not in this list." Button **Save them to a file**. The file is `banki-other-decks-2026-12-18.banki`. Toasts: "Backup saved." · "banki couldn't make the backup."
- A card shows only its own images. Links keep their words and go nowhere. An SVG image shows like any other image.

## 15. Lists (new)

All strings below are new.

- Import screen, under the drop zone: link **Paste a list or open a CSV**.
- Screen: back link **Import**, title **Paste a list**. Field label **One card per line**, placeholder "huske - to remember" / "kanskje - maybe". Button **Open a file**, then the file name.
- File errors: "This file isn't text. Save your sheet as CSV and open that." · "This file is too big for a list. Split it in two."
- Preview: only the cards that come in. Heads **Front** · **Back**, button **Swap**, button **37 more** _(new)_. Cards the deck has: "3 already there" (opens the list). All of them there: "Nothing new." and no Add button _(new)_.
- No card found: "No cards yet. Put a tab, comma, semicolon or \" - \" between front and back."
- Lines that make no card: "1 line makes no card" · "3 lines make no card", then "Line 3, no back" and the line. Reasons: "no front", "no back", "column names", "a comment".
- Deck: field **Deck** (first choice **New deck**), field **Name**, "A deck needs a name." An Anki file with several decks: "The file names 3 decks. All cards go in this one."
- Button **Add 42 cards** ("Add 1 card"), **Adding…** while it saves. Error toast "banki couldn't add the list."
- Result: **Norsk words is in.** (new deck) · **Norsk ord has more cards.** · **Nothing new for Norsk ord.** A sub-deck has its own name only, or its path when two decks have that name. One line: "42 cards added · 3 already there". Buttons **Study now** · **Back to decks**, then **Undo**.
- Toasts after Undo: "List taken back." · "List taken back. 1 card you studied or changed stays." · "List taken back. 2 cards you studied or changed stay." Error: "banki couldn't take the list back."
- From a deck _(new)_: button **Import** on the deck page, also with no cards. Screen: back link with the deck's name, title **Import**, no deck field. Result: **Back to deck**. Ctrl+K: **Import to Norsk ord**. Shortcuts dialog, Deck: I Import cards.
- Shortcuts dialog, Paste a list: Ctrl+Enter Add the cards · Z Undo, after you add · Esc Back · Enter Study now, after you add

## 16. Move cards and decks (new)

All strings below are new.

- Card editor: the **Deck** field is on Edit card and on the read-only sheet too, above Front. On Edit card, **Save** moves the card. On the read-only sheet, a new deck moves it at once.
- Deck list in the field and in the sheets: emoji and full name ("Norsk › Verb"), parents cut first. With more than 8 decks, a search field "Search decks". No match: "Nothing found."
- Selection bar (it takes the place of the search row): **Clear selection** (×) · "2 selected" · **Select all 1,240** (only when not all are selected) · **Move** · **Pause** (**Unpause** when every selected card is paused) · **Replace** · **Delete** (danger text). Checkbox of the header, for screen readers: "Select all cards".
- Move sheet: title "Move 2 cards" ("Move 1 card"), then the deck list. One press moves.
- Toasts, each with **Undo**: "2 cards moved to Verb." ("Card moved to Verb.") · "2 cards paused." · "2 cards unpaused." · "2 cards deleted.". No card to move: "Already in Verb." (no Undo).
- Deck menu: **New sub-deck** opens a sheet with title **New sub-deck**, field **Name**, buttons **Cancel** · **Create**. **Move deck** (only when there is a place to go) opens a sheet "Move Verb" with **Top level** (only for a sub-deck) and the decks.
- Toasts for decks, with **Undo**: "Made Verb in Norsk." · "Moved Verb to Norsk." · "Moved Verb to the top." · with a taken name: "Moved Verb to Norsk as Verb (2)."
- Errors: "banki couldn't move the card." · "banki couldn't move the card back." · "banki couldn't move the cards." · "banki couldn't move the cards back." · "banki couldn't delete the cards." · "banki couldn't bring the cards back." · "banki couldn't move the deck." · "banki couldn't move the deck back." · "banki couldn't undo that."

## 17. Phone app (new)

The phone app uses the words above. It differs only here.

- A fault inside banki during an import: **Something went wrong in banki.** "Your file is fine. Close banki and open it again." _(new)_
- Import box: always "Add an Anki deck".
- While a backup, a restore or an export runs, a spinner shows with: "Backing up…" _(new)_, "Restoring…" or "Exporting Norsk ord…" _(new)_
- A closed save dialog (Android) or share sheet (iOS) says nothing and changes nothing. "Backup saved." shows only after the file is written.
- Review and Done for today use the words of the web (section 9). The phone has no keys, so no key hints and no replay key. A failed rating, Skip or Undo has **Try again** on its toast.
- The deck screen, the card editor and the deck dialogs use the words of sections 7, 8, 12 and 16. _(new)_
- A card side that is read-only shows its text only, without pictures or formatting.
- Not in the phone app yet:
  - **Paste a list or open a CSV**
  - adding a sound to a card, and recording
  - read aloud (section 21)
  - Export as CSV, Print, find and replace, and the line that a card is here already (section 22)
- **Type the answer** _(new)_ is the deck menu item and dialog title, where the web says **Type and read aloud**: the phone cannot read aloud yet. The dialog has the switches **Type the answer** and **Play sound automatically**.
- A side of a picture that cannot be drawn on a phone (SVG, or a picture that is gone) makes its card open read-only.
- **Hide parts of a picture**, before there is a picture: **Choose a picture** and **Take a picture** _(new)_. A phone has no paste or drop.
- Card editor, stars, tags, history, Start again, fill-the-blank and picture cards use the words of sections 20, 23, 28 and 29.
- A field of the card editor shows its pictures small under it, with the words of section 18. A picture that is not stored, or an SVG, is a small box with its file name. A sound is a small box with its file name, and its × reads as in section 24: "Remove huske.mp3 from the front".

## 18. Two-way cards and pictures (new)

All strings below are new.

- Add card only, under Back: checkbox **Also ask back to front**. Sample: "huske" / "to remember" gives a second card, "to remember" / "huske".
- Each field has a small picture button in its corner. Screen reader: "Add a picture to the front" · "Add a picture to the back".
- A picture shows small under its field, with a × on its corner: "Remove picture 1 from the front".
- A file that is not a picture: "banki can't use that file as a picture." Error toast: "banki couldn't add the picture." (a full or blocked disk shows its storage line).
- A card side with only a picture reads "Picture" in lists and toasts.

## 19. Progress (new)

All strings below are new. The web and the phone app.

- Nav item and tab: **Progress**, between Decks and Import. Deck menu: **Progress**. Ctrl+K: **Progress**, and **Progress of Norsk ord** for the current deck.
- Band: title **Progress**, then a button with the choice of deck: **All decks** (screen reader: "Deck: All decks"). It opens the deck list in a sheet titled **Deck**. One deck also has a back link to that deck, with the deck's name.
- **Today:** three numbers, each over its words: "30" done · "6 min" studied · "0" due. Less than a minute: "< 1 min".
- **Done** and **Due:** one chart each, no sentence. Nothing: "Nothing yet." and "Nothing due."
- **Cards:** a bar (with two stages or more), then a number over each word: Learning · Known · Known well (21 days or more) · Paused · New. One with no cards is not there.
- **Remembered:** "87% of 240 reviews". Under 20 reviews the panel is not there.
- The line over a chart of more than 10 days: "Today · 37 cards · 6 min" · "Tue 23 Dec · 37 cards". Times: "0 min", "under 1 min", "6 min", "1 h 20 min".
- No cards: **No cards yet.** With no decks also the button **Import from Anki**. A deck that is gone: **That deck isn't here.** **Back to decks**.
- Shortcuts dialog, Progress: ← / → Move along a chart · Esc Back

## 20. Stars, tags, filters and Study these (new)

All strings below are new. Sample: deck "Ferie" with the sample cards; "huske" has the tags `verb` and `norsk::a1`.

- Review: a star button on the corner of the card. Screen reader: "Star", on or off. F is its key.
- Card editor: field **Tags**, placeholder "Spaces between tags". **Star** / **Unstar** in the action bar. The read-only sheet has the Tags field too, with **Save tags** after a change.
- Star toasts, each with **Undo**: "Card starred." · "Star removed." · "3 cards starred." · "Stars removed from 3 cards.". Error: "banki couldn't change the star."
- A starred card row: a small star, read out as "Starred".
- Selection bar: **Star** (**Unstar** when every selected card is starred) · **Tags**.
- Tags sheet: title "Tags for 3 cards", field **Add tags**, the tags of the cards with × ("Remove verb"), buttons **Cancel** · **Add**. When other cards share a note: "Cards from the same note change too."
- Tag toasts, with **Undo**: "Tags added to 3 cards." · "Tag removed from 1 card." · "Nothing to change." (no Undo). Error: "banki couldn't change the tags."
- Filter chips: "Starred · 3" · "Often forgotten · 2" · "Paused · 12" · **Tags**. Tag list: title **Tags**, "Search tags", each tag with its number of cards. A chosen tag chip reads "norsk › a1" with ×; screen reader: "Clear tag norsk::a1".
- No match with filters and no search: **No cards match these filters.**
- Button **Study these · 3**.
- Done after Study these: **That's all of them.**, the count line only, then **Back to deck** (main) · **Back to decks**.
- Shortcuts dialog: Deck: F Star card. Review: F Star card. Done for today: Enter Back · Esc Back.

## 21. Type the answer, read aloud (web)

All strings below are new.

- Deck menu item and dialog title: **Type and read aloud**. Buttons **Cancel** · **Save**
- Switch: **Type the answer**. Two lists: **Read the front in** · **Read the back in**, with **Off** and the languages of the voices ("Norwegian Bokmål (Norway)", "British English"). Switch: **Play sound automatically** (reads each side, or plays its own sound file)
- Line under the lists: "Only voices on this device, so card text stays here." With no such voice: "This device has no offline voice. Sounds in cards still play." With no such voice and no saved language, the two lists are not there.
- A saved language with no voice here stays in its list as "French (no voice here)". Its side gets no button.
- A sub-deck that has no options of its own: "Same as the deck above. A change is for this deck and its sub-decks."
- Review, before the answer: field placeholder **Type the answer** (name for screen readers: "Your answer"), then **Show answer** with the key hint **Enter**. Sample: card "to look forward to", answer "å glede seg til".
- Review, after the answer, when something was typed: "✓ Right", or the line of what you typed. Wrong letters are struck through, and a hyphen stands for each missing letter. The card shows the answer.
- A screen reader hears "Right: huske." or "Not the same. You typed kansje. The answer is kanskje. Missed: k." ("Wrong: e." for letters too many; "a space" for a space).
- Read aloud buttons (screen readers): **Read the front aloud** · **Read the back aloud** · on a cloze card **Read aloud**. On the button: **Read**, with the key hint R.
- Shortcuts dialog, Review: R Play again (the sound, or the voice when there is none) · X Sound speed · S Read aloud · Ctrl+Z Undo, while typing

## 22. Export, print, doubles, find and replace (new)

All strings below are new. Web only.

- Deck menu: **Export** (the phone app keeps **Export to Anki**). It opens a sheet "Export Norsk ord" with three choices and **Cancel**: **Anki file** "Cards and progress" · **CSV file** "For a spreadsheet" · **Print** "Paper or PDF".
- CSV toasts: "Exported Norsk ord." · with pictures or sounds in the deck: "Exported Norsk ord. Pictures and sounds are not in it." Error: "banki couldn't export that deck." with **Try again**. The first line of the file is `front,back,tags,deck`.
- Page to print: link **Back**, button **Print**, the deck name, then a table with heads **Front** · **Back**. No cards: "No cards to print." The deck cannot be read: "banki couldn't read that deck." Over 1,000 cards: "Cards 1 to 1,000 of 20,000. Print one part at a time." with **Previous** · **Next**.
- Card editor, under Front, when a card of the deck or its sub-decks has this front: link **Already in this deck**.
- Selection bar: button **Replace**. Sheet **Find and replace**: fields **Find** and **Replace with**, checkbox **Match capitals**, up to 3 changes (the words before, struck out, and after), buttons **Cancel** · **Replace**. Sample: find "house", replace with "home".
- Count line: "3 cards will change." ("1 card will change.") · "Nothing to change." Then, when it applies: "2 sides banki can't edit have it too. They stay." ("1 side banki can't edit has it too. It stays.") · "1 side would be empty. It stays." ("2 sides would be empty. They stay.")
- Toast with **Undo**: "Changed 3 cards." Errors: "banki couldn't change the cards." · "banki couldn't change the cards back."
- Shortcuts dialog, Print: Esc Back

## 23. Picture cards (new)

All strings below are new. Sample: title "Huset", note "house".

- Add card sheet, one quiet button: **Hide parts of a picture**. It is not there while the card has a sound or a recording.
- Box editor: sheet title **Hide parts of a picture** (a new one) or **Edit card**. **Deck**, then **Choose a picture** and "Or paste one, or drop it here." (touch: "Or paste one.") With a picture: **Add box** · **Remove box** · **Undo**, one line, the check **Hide the other boxes too** (on for a new picture), **Title above the picture**, **Note on the answer**, **Tags**, then **Cancel** · **Save and add another** · **Save**. A card that is here also has the action bar: **Star** · **Pause** · **History** · **Start again** · **Delete**.
- The line: "Draw a box over each part to hide." · "2 cards, one for each box." Save with no box: "Draw at least one box."
- Toasts: "2 cards saved." ("1 card saved.") · "Card saved." · "Box removed, with its card." · "2 boxes removed, with their cards.", both with **Undo**. Errors are the card editor's.
- Card rows and search: the title, or "Picture" with no title; second, "Box 1 of 2".
- Card face: the asked box is yellow with "?". The answer frames it in fjord and shows the picture under it. Screen readers: "Box 1 of 2 is hidden" · "Box 1 of 2 is open".
- A picture card has no field to type in. Read aloud says its title and the note, never the boxes or the picture.
- Keys list, Hide parts of a picture: Arrows Move the box · Shift+Arrows Size the box · Del Remove the box · Ctrl+Z Undo a box change. Ctrl+Enter and Ctrl+Shift+Enter save, as in the card editor.

## 24. Sound and video (new)

All strings below are new.

- Card: a play button for each sound, **Play huske.mp3** / **Pause huske.mp3** for screen readers. In Review the button is wide and says **Play** / **Pause**, with the key hint R. Speed, as tall and beside it: **1×** · **0.75×** · **0.5×** ("Speed 1. Change to 0.75"), with the key hint X.
- A file that cannot play: "banki can't play clip.avi here." A video that is not in the deck: "banki can't find clip.mp4 in the deck." Phone, big video: "clip.mp4 is over 10 MB, too big to play on the phone."
- Card editor: a small sound button in the corner of each field. Screen reader: "Add a sound to the front" · "Add a sound to the back". A sound shows with its file name and ×: "Remove huske.mp3 from the front".
- The box of the sound button: **Record** · **Choose a file**.
- Recording: "Allow the microphone to record." **Cancel**. Then "Recording", "0:05 of 3:00", **Stop** · **Cancel**. Then a play button, **Keep** · **Throw away**.
- Refused: "banki may not use the microphone. Allow it in your browser, then try again." No microphone: "No microphone found." Other: "banki couldn't record."
- Plain http: "Recording needs https. You can still choose a file." A browser that cannot record: "This browser can't record sound."
- A file that is no sound: "banki can't use that file as a sound." Too big: "That sound is over 10 MB. banki takes smaller ones." Error toast: "banki couldn't add the sound."

## 25. Phone: search and selection (new)

All strings below are new.

- Decks, under the band, when there are decks: a field "Find a card or a deck" (the words of the command menu, section 10). While it has text, the decks and **New deck** give way to **Go to a deck**, **Cards** (5 rows at most: front, back, deck) and "Nothing found." **Clear search** empties it.
- Deck screen, under the buttons, until your first long press, and not while you search: "Hold a card to select it." A screen reader offers the action **Select** on a card.
- The selection bar, the Move sheet and their toasts use the words of section 16.
- Card editor, in the corner of a field: two small buttons, "Add a picture to the front" (the words of section 18) and "Take a picture for the front" ("… the back").
- The camera is not allowed: toast "Allow banki to use the camera in the phone's settings."

## Toasts _(new)_

Every toast ends with a full stop, also before its **Undo**: web and phone app.

## 26. Search, memory mode and the page to print

- Nav: **Search**, over Decks in the sidebar. A round button with the same name in the phone's top bar. It opens the command menu.
- Import result in memory mode: the line of Decks, "Decks aren't saved in this window. They're gone when you close it."
- Page to print, back link: a chevron and the deck's name. With no deck: **Decks**.
- Deck that is gone: **That deck isn't here.** and the button **Back to decks**.

## 27. Settings

All strings below are new. The web and the phone app, which has no Keyboard shortcuts button.

- Nav: **Settings**, at the foot of the sidebar and a round button in the phone's top bar. It takes the place of the theme and About buttons. Ctrl+K: **Settings**, and **Change theme** stays.
- Band: title **Settings**.
- **Theme:** **System** · **Light** · **Dark**.
- **Study:**
  - **How well to remember:** **80%** · **85%** · **90%** · **95%**, note "Higher means more reviews, from your next rating."
  - List **Day starts at:** Midnight · 1 am · 2 am · 3 am · 4 am · 5 am · 6 am.
- **New decks:** field **New cards a day** · switch **Play sound automatically**.
- Buttons: **Backup** · **About banki** · **Keyboard shortcuts** (wide windows). Each opens its dialog.
- A failed save: toast "banki couldn't save that."
- Shortcuts dialog, Settings: Esc Back to decks.

## 28. Fill-the-blank cards (new)

All strings below are new. Sample: "Oslo is the capital of Norway.", hint "country".

- Under the front of Add card: **Hide this**, then **Undo** after a change. Keys list, Fill-the-blank: Ctrl+Shift+C Hide the selected words.
- "Select the words to hide first." · "banki can't hide that. Select words outside a blank, or all of it." · "A blank has no end. Check the {{ and }}."
- One row for each blank: its number, its words, a field **Hint**. Screen reader: "Hint for blank 1" · "Remove blank 1: Oslo".
- With a blank: the back is **Note on the answer**.
- From two cards up, and while no card goes: "2 cards, one for each blank." · With one number on two blanks: "2 cards from 3 blanks."
- "The card for blank 2 goes when you save." · "The cards for blanks 2 and 3 go when you save." · Save with no blank: "Hide at least one word."
- Toasts: "2 cards saved." ("1 card saved.") · "Card saved." · "Blank removed, with its card." · "2 blanks removed, with their cards.", both with **Undo**.
- Edit card of an imported note: its own field names. Anki's "Text" and "Back Extra" are **Front** and **Note on the answer**.
- Lists, search, CSV and print show a hint in brackets: "Oslo is the capital of [country]."

## 29. Card history, start again, order, undo an import

Order of new cards, in the deck's **New cards a day** dialog:
- Field **Order of new cards**: chips **As added** · **Mixed**

Undo an import, on the result of a new import:
- Text button **Undo import**, under **Study now** and **Back to decks**; **Removing…** while it works. Not after an update, and not once a card of the import was reviewed.
- Toast **Import removed.** Decks opens.
- "You reviewed a card of this import, so it stays." · "banki couldn't undo the import."

History of a card, in the card editor:
- **History** in the action bar, closed at first. A card with no history has none.
- One line for each entry, newest first: the date (**18 Dec**, with the year when it is not this one) and **Good, next in 5 days** (also **next in 10 min**, **next in 2 hours**). A row from Anki has the rating only. **Started again**. **Known already**. **Due date set by hand**.
- More than 5 entries: **Show all 14**

Start again:
- In the card editor: **Start again**. Toast **Card starts again.** with **Undo**.
- In the selection bar, beside Pause: **Start again**. Toast **3 cards start again.** / **1 card starts again.** with **Undo**.
- Nothing to change: **Those cards are new already.** / **That card is new already.**
- Errors: "banki couldn't start the card again." · "banki couldn't put the cards back."

## 30. Sync and logins (web)

- Signed out: **Sign in** (nav, command menu, Settings, empty Decks).
- Signed in: the nav shows the login name. Screen readers: the name and the state, "kari, Synced 14:02". The command menu and Settings: **Sync**.
- Session ended: **Sign in again** (nav, command menu, Settings).
- Sign in sheet: title **Sign in** (or **New login**). The bar **Sign in** · **New login**. Fields **Name** · **Password**. The button in the field: **Show password**. Buttons **Cancel** · **Sign in** (or **Create**); **Signing in…** while it works. With a set name, also the text button **Sign out**.
- State sheet: title is the login name. One line: **Synced 14:02** (with the date when it is not today) · **3 to send** · **Syncing…** · **No connection** · **Sync failed** · **Reload to sync**. Under a problem, also "3 to send" when something waits.
- Buttons: **Sync now** (**Syncing…**; with an old banki, **Reload**) · **Password** · **Sign out** (**Signing out…**) · **Delete**.
- Change password: fields **Old password** · **New password**, buttons **Cancel** · **Change**. Toast "Password changed."
- Delete login: title **Delete login**, "This device keeps its decks.", field **Password**, buttons **Cancel** · **Delete**. Toast "Login deleted."
- Sign out question: title **Sign out?**, "3 changes are not sent." ("1 change is not sent.") or, with nothing to send and the session ended, "The decks leave this device." Buttons **Cancel** · **Back up** · **Sign out anyway** (or **Sign out**).
- Error lines: "Wrong name or password." · "Wrong password." · "That name is taken." · "Pick another name." · "8 characters or more." · "Too many tries. Wait 15 minutes." · "New logins are off." · "No connection." · "Sign out first." (the decks are of another login) · "No backup, so not signed in." · "Sign in again." · "Too big to send." · "Reload banki." · "That didn't work."
- Sign out failed: toast "banki couldn't sign out."
- Empty Decks during the first sync: **Getting your decks…**
- Restore question while signed in: "This replaces the decks on every device."

