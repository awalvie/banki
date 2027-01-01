# banki design

Approved look: the "banki style" page (https://claude.ai/artifact/2svv7cWMdBnxiz4D1MHcqY), step 3, 2026-12-18.
Values live in `app/src/styles/tokens.css`. Components read only the semantic names there.

## In one line

Headspace's system, banki's own drawings. Drawn but calm. A tool, a bit serious, a bit round.

## Rules

1. **Drawings carry the hand-made feel. The UI stays clean.** Cards, buttons and panels are soft and round, with no wobbly edges, outlines, or fake paper. Hand-drawn UI was tried and rejected.
2. **Every drawing means something.** A deck's cover, the import box, the done-for-today window. No decoration for its own sake, and never the same drawing twice on one screen.
3. **One warm colour owns a surface.** Flat colour, edge to edge, behind a drawing. No gradients.
4. **Plain ground, lots of room.** One idea per surface. Colour goes in drawings and fields; the working parts stay quiet.
5. **Little text.** Show, don't label. No help lines on the main screens. The keys live in the `?` list, not on the buttons. One exception: on wide windows Review shows the key on Show answer, Skip and the rate buttons.
6. **Every element has a job.** If you can't say why it's there, remove it.

## The owner's bar

Check every screen and state against this list, phone and desktop, before the owner sees it. Each line is a flaw the owner found.

- **Nothing floats.** Content starts under the band, on the title's left edge. No block alone in the middle of empty space.
- **No empty bands.** A band is as tall as its text and drawing need.
- **Room between parts.** Icon, name and count never touch. A row's inset is the same on the left and the right.
- **Two lines per button at most.** Name, then one small fact. No third row.
- **Few words.** Say a thing once. A result is a title, one line, and the buttons.
- **One layout per kind.** The same kind of screen looks the same every time.
- **Notes sit under the content they are about,** never above it.

## Colour

| Name | Light | Dark | Use |
|---|---|---|---|
| `--bg` | paper `#FBF3E4` | `#15242E` | the ground |
| `--bg-sunk` | sand `#F1E4CC` | `#0F1A22` | panels behind |
| `--surface` | cream `#FFFCF5` | `#1D303C` | the card face |
| `--text` | ink `#15323A` | `#F3EADA` | text |
| `--text-muted` | `#4a5e61` | `#9FB0B5` | answers, meta |
| `--accent` | fjord `#1B6F70` | `#E9B04F` | one main action ("Good") |
| `--progress` | sun `#F6B93B` | `#E9B04F` | sun, bars, the wavy rule |
| `--danger` | cabin `#D9532F` | | errors only |

`--danger-text` is the cabin red, darkened on light grounds, for small danger text (6:1).
The palette (sun, peach, fjord, fjord-soft, cabin, mist) is for drawings and deck fields.
Cream is the owner's choice and stays, even though the detector flags it.

Dark mode: one deep blue-grey, outlined quiet buttons, a softer yellow accent, and the sun becomes a moon.

## Type

- **Gabarito** (700–800): the word on a card, titles, button labels.
- **STIX Two Math**: a pronunciation on a card, "/¹dʉː/" or "[hʉːs]" (2026-12-26). It has every phonetic sign; Gabarito and Onest do not. It is smaller than the word, muted, and takes only its own line height. A 1 or 2 at the start is a small raised tone number. Alone on a side, it is as big as a word.
- **Onest** (400–600): everything else.
- Sizes: 13 · 15 · 17 (body) · 20 · 24 · 34 · 48, and the card word at 56–88. These are px at the usual 16px. The tokens are in rem, so text follows the browser's text size setting. Emoji in tiles are icons and keep their size.
- **Tab labels** stop at 4.4% of the window width, so four tabs fit with large text.
- **Large text** (`max-width: 22em`, so a phone at about 125% text and up): buttons wrap their label, dialog buttons stack, the rate buttons sit 2 by 2, and rows let their counts wrap. A long deck name takes 2 lines at most in Review, and 3 in the band of a deck and on the import result, in a smaller size. Nothing changes at the usual size.
- Fonts are bundled, never loaded from Google.

## Shape and space

- Radius: 12 small · 20 buttons in a group, fields, list rows · 28 card face · 32 panels · pill for stand-alone buttons. The Show answer button shares the rate buttons' 20, so the swap does not change shape.
- Space scale only: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. 8 title to sub-line, 12 between list items, 16 inside a group, 24 between blocks, 32 around sections.
- One page gutter, `--gutter`: 16 on phone, 24 from 760px. Pages, bands, panels, the top bar and sheets all use it. Nothing sets its own side padding.
- One content column (840px max), centred in the main area. Titles, back links, lists, tables and drop zones all share its left edge.
- Heading block: back link, 16, title, 8, sub-line (regular weight, muted).
- Control heights: 48 (primary, fields, dialogs) and `--control-h-sm` for inline controls (toolbar, row actions, icon buttons): 40 on desktop, 44 on phone, so every inline control is a touch target. Fields match their button row. Paired buttons are equal width. Action buttons are full width on phones and natural width side by side on wider screens.
- **Sheets:** 16 from the title to what is under it. Search fields look like the other fields of a sheet. Two buttons side by side in a dialog have the same width. The emoji of a cover are four in a row under 760px, so each is large enough to touch. The filter chips are tighter under 760px, so that the usual set fits one row at 390px.
- **Placeholders** are `--text-muted` at full strength.
- **Toasts** end with a full stop.
- The word on a card balances its lines at every size.
- Cards and dialogs have equal padding on all sides: 32 desktop, 24 phone, 16 list rows. On phone a full-screen panel (review, done) uses the gutter, and a sheet uses the gutter at the sides.
- Mixed text sizes in one row share a baseline. Drawings never clip their own shapes and keep 24 clear of text.
- Hit areas at least 44px.
- **Result screens:** the emoji stands before the first word of the title on a wide window, and over the title on a phone. A note is one block, icon and words, aligned left.
- **Card banki cannot show:** the line that says so comes first. The card's source is under it, small and muted.
- **Scrim:** the dim behind a dialog or sheet is `--scrim`, 80% ink (85% in dark). Nothing behind it reads. When a question needs the whole page, the page behind it shows nothing else (the import "already here" question hides the drop zone).
- **The house is whole.** On the scene and on the strip, the house and its shore keep to the left edge, so a narrow frame cuts the hills and not the house.
- **Deck rows:** a long name takes two lines on a phone. The name link covers the whole row (a stretched `::after`), so the row is one hit area; the buttons sit above it.
- **Shortcuts dialog** (2026-12-26): the way to it is always in view on a wide window: **Shortcuts** with its key **?** at the foot of the sidebar, a keyboard icon in the header of Review (all its buttons are icons and the count is under the name, because a deck name can be long), and Search shows Ctrl K. It opens on the keys of the screen you are on and the ones for everywhere, in one column: what it does at the left, its keys at the right. **All shortcuts** shows every screen. Settings and Print have only Esc, so there it opens on all. Each key is a cap of its own (Ctrl, then Z), and the key hints on buttons have the same shape. In the full list groups flow in three columns from 1200px, else two (CSS columns, a group never splits), one column on phones. It fits a 1280x800 window; if the window is shorter, the list scrolls and fades at the bottom edge.

## Motion

- Fast (120ms) for press and hover, 220ms to show an answer or move a card, 600ms only for "Done for today" (the sun sets).
- Show answer: the wavy rule draws itself and the answer slides up.
- Rate: the button dips, the card leaves left, the next one comes in from the right.
- All motion is off under reduced motion, also vaul's sheets.

## Key pieces

- **Review screen ("Horizon").** One sand panel holds everything. On wide windows the deck's drawing fills the whole window behind the panel; on narrow ones it is a strip on top. The sun walks a dotted path (dots evenly spaced, filling as cards are done; at night no dot is drawn under the moon) and sets when you're done. Panel header: deck emoji, deck name, "35 left" in muted text, an Edit pencil (E) and a round × to exit (Esc). Then the card face. Below it, one wide teal "Show answer" button (Space); once shown, it becomes four rate buttons (1–4): Again · Hard · Good · Easy, each with the next interval. Good is the accent. After a rating a small Undo button shows (Z); its toast names what it undid.
- **I know this already** (ADR 0019). A quiet line of text under the four ratings, on every card. Key K. It shows with the answer, as the ratings do: a person checks first, then says so. Its room is there before the flip, so nothing moves. It is no rating, so it is no fifth button: in the row it took room from **Show answer** and looked like one. On the card itself it hung alone (2027-01-02, picked from four mocks). On a phone on its side it stands beside the buttons.
- **Type the answer and read aloud** (ADR 0012). Both are per deck, in one dialog from the deck's ⋯ menu: **Type and read aloud**.
  - The field sits over **Show answer**, outside the card, so it stays when the card scrolls. Enter shows the answer, and 1 to 4 work at once. An empty field is allowed.
  - The comparison takes the field's place, over the rate buttons. The card and the buttons do not move. The card shows the right answer, so this does not say it again. A right answer is **✓ Right**. A wrong one is the line of what you typed: a wrong letter is struck through and a hyphen stands for a missing one, so colour is not the only sign. A screen reader hears the result, the answer and the mistakes in words. banki picks no rating.
  - On a device with a mouse the field has the focus when a card comes. Then plain keys are text: Z is **Ctrl+Z** in an empty field, and E and S are their buttons.
  - With a phone's keyboard open, the screen is as tall as what is left over it: no drawing, and the card scrolls between the header and the field.
  - Read aloud is a small button under each side, as a sound's play button, and the key S. A side with no voice or with its own sound has no button. The deck options say why there is no voice. With no voice on the device and no saved language they have no lists, only that line.
  - **Play sound automatically** reads each side, or plays the card's own sound. So it stays with no voice.
- **Sound and video** (ADR 0014). A sound is a play and pause button under its side: in Review a wide one with its word and key (2026-12-26: the round one was hard to find and to hit), elsewhere a round one. A video is a box the size of a picture, with the same button on its corner. After the buttons stands the speed (1×, 0.75×, 0.5×), as tall as they are, one for a card. A file that cannot play is one short line in place of the button.
- **Cards always fit.** The start of a card can always be reached.
  - Front size follows the length of its plain text: up to 20 characters the card word (56–88), 21–60 at 34–48, over 60 at 24 with line height 1.3. A short question over a picture uses 34–48; one word stays big. A long cloze sentence also drops to 24. The rule is `app/src/shell/card-size.ts`, shared with the phone app.
  - **No word breaks.** A word that is wider than the card makes its side smaller until it fits, down to 24px (1.5rem, the size of a long text). Under that, the word breaks. The two sides of a cloze card take one size (`use-card-fit.ts`, `fittedSize` in `card-size.ts`, shared with the phone app).
  - Text and a picture have 12 between them.
  - **More to read below:** while the face scrolls and there is more, its bottom edge fades. The list of the command menu does the same (`shell/more-below.ts`).
  - Short content sits in the middle. The hidden answer holds its room only when question and answer both fit. If not, the card starts at the top, and the flip scrolls (no smooth scroll under reduced motion).
  - **The scroll after Show answer**, on phone and desktop (`app/src/shell/use-card-fit.ts`): (1) If the answer is in view from the start, the card does not move. (2) If the pictures of the question can give up the missing room and keep half their height, they get smaller, and the card does not move. (3) Else the wavy rule goes to the top, as far as the card scrolls. (4) The top edge never cuts a line, formula or picture of the question. When it would, the card stops over it if the whole answer stays in view. Else the card goes past it, with room added under the answer. A tall picture can thus be out of view; a scroll up shows it.
  - On a wide window (from 760px wide and 500px high) the card face grows with its content, up to the room the window has. The next short card is small again. If question and answer do not both fit, the face has its full height from the question on. Thus the buttons do not move on the flip. The two sides of a cloze card also share one height.
  - A tall panel does not stay in the middle. The space above it is at least 17% of the window height (less on a low window), so that the sun's path stays in view. The space below it can be 32px.
  - Pictures take at most 40% of the window height, less where the card face is small.
  - Code (15px), lists and tables read from the left, as one block in the middle. On a wide window, the panel grows up to 960px for wide code or a wide table. Code and tables that are wider than that scroll on their own.
  - Maths is drawn in the text colour, at the size of the text around it. A formula on its own line, or a formula wider than the card, scrolls on its own, like code. The sign after a formula stays on its line. A formula that banki cannot draw shows as its source: small, muted, no error colour. A blank in a formula looks like the blank of a sentence. For the front size, a formula counts as the signs that it shows, and a formula on its own line gets at least the 34-48 size.
  - Under 500px of window height (a phone on its side) there is no strip, the card face takes what is left, and the buttons are lower.
- **A low phone** (under 600px high, 320x568 say). Review takes less room above and between, the buttons under the card are 60px high, and the card can be 172px, so both rows of the rate buttons are in view, also with a typed answer.
- **Deck covers.** Each deck has a drawing (used on the review strip and in the deck list) and an emoji the user picks.
- **Buttons.** Primary: accent fill, pill. Secondary (one style everywhere): 2px inset ink ring, pill. Danger: `--danger-fill`, pill, only for a button that throws work away. Quiet: `--control` fill, radius 20. Focus: one thin ring on `:focus-visible` only; no autofocus on page load.

## Sync and logins (web, ADR 0018)

Only where the server has sync (`api/hello` answers), or with a login on the device. Else nothing shows.

- **The way in.** Signed out: **Sign in** in the nav (sidebar foot; on a phone a pill in the top bar), in the command menu, in Settings, and on the empty Decks screen, where a new phone lands.
- **Signed in:** the nav shows the login name and a state mark. The shape says the state, not only the colour: a tick (all is on the server), a full dot (waits to be sent), a ring (no connection, a failure or an old banki), "!" (the session ended; the entry is then **Sign in again**).
- **One sheet** for everything of the login. Its title and body change in place: sign in, state, change password, delete login, sign out. The state is one line. No sentences that explain.
- **Sign in and New login** are two halves of one bar. It is not there when the server takes no new logins, or when the name is set (a session that ended).
- **Sign out asks only when something can be lost:** changes that cannot be sent, or a session that ended (banki cannot know what the server has). Else it syncs and signs out at once.
- **After a sign out** the screens start anew: no toast, list draft, import result or backup date of the person before stays.
- **First sync of a device:** Decks says **Getting your decks…** and not "No decks yet."
- **The backup hint.** Signed in, there is no dot on Backup and no "Keep a backup" line: the server has the decks too, and rows from a sync would light the dot for ever on a device that never saved a file. It comes back when the session ends or the login is deleted. A restore while signed in says that it replaces the decks on every device.
- **What a sync brings in** shows at once, at most one read of the screens in a second. In a review and in a card editor banki only sends, and gets pictures and sound: a card does not change under a person's hand, and typed text is not lost.
- A review run that was left reads again after such a sync: a card or a deck that another device deleted drops out, and the run goes on. A picture or a video that comes after its card shows without a reload.

## Keys and focus

- **Letters are screen keys.** The deck list and the card lists have no type-ahead, so S, N and I never jump to a name.
- **A keyboard user never starts from nothing.** On Decks, Down goes to the first row and S studies the first deck with cards due (else new). After a review, that deck's row has focus. On the import result, **Study now** has focus.
- **A dialog or sheet opens with focus on its first control.** The sheet itself never has a ring. Rings show for keyboard use only.
- **Toasts** are at the top centre on every width, so they cover no button of a dialog. Where the nav is a top bar, they come under it. Only **New version ready.** is at the bottom: it stays until you press it.
- **Actions stand on something** (2026-12-29). No loose lines of text on a sheet.
  - **Action bar:** the quiet actions at the foot of a sheet are one sunk bar, an icon over one word. Card editor: Star, Pause, History, Start again, Delete. Login: Password, Sign out, Delete. Delete is last, in the danger text colour. The words are those of the selection bar.
  - **Rows:** in the command menu and in the deck menu on a phone, each group is a sunk panel with a line between its rows. Each row starts with an icon or the emoji of its deck, in one column. The deck menu on a wide window has the icons too. The picked row is filled in both themes.
  - The Android app still has the text lines.
- **Command menu.** Each word you type must be a part of a row's words; scattered letters do not count. A card row is one line. A deck name takes two lines at most; a sub-deck keeps its own name. The names of its parents are cut only when the path does not fit, and at least 8 letters of them stay. The emoji stands beside the name. A card hit shows its deck on one line, cut the same way.
- **Cards in the command menu.** From 2 characters, a **Cards** group shows under the decks and commands: front, back in quiet text, deck name, 5 rows at most. The search uses the words the sides show, in every deck, also paused cards and cards banki cannot show. A card whose front is the query comes first, then one that starts with it, then other fronts, then backs. Enter opens the card editor; Esc goes back to where you were. The search waits 150 ms after a key, reads the cards in parts so the field stays quick, and drops the answer to an old query. The words stay in memory. A write drops only the cards whose words it changed, so a search after an edit does not read every card again.
- **Study ahead.** Done offers **Review tomorrow's cards**, a secondary button. The rules are in ADR 0008.
- **Backup dot after ratings.** It comes back after 200 ratings since the last backup (ADR 0008).
- **A deck name of one long word wraps** in every title, dialog and toast, so no button goes out of its box.
- **Lasting storage.** banki asks the browser for it at an import, at a list, and at the first deck you make.

## Screens (v1)

The clickable flow prototype shows every screen and state (branch `prototype/flow`, open `app/dist/index.html?flow`). Behaviour and copy are in `docs/prd.md`.

- **Navigation.** Wide: a deep-teal sidebar with the banki mark (text on the hill's baseline), Search, Decks, Progress, Import, Backup, and Settings and shortcuts at the foot. Search opens the command menu, for a hand with no Ctrl+K. Narrow: a 56px top bar with the mark (its name stops growing with large text), the account pill where there is sync, and the Search and Settings buttons, and a bottom tab bar (Decks, Progress, Import, Backup, icon and label) with the active tab as one pill. Review and Done hide the nav.
- **Page header band.** Decks, Deck, Progress, Import and Settings open with a drawn landscape band; the title sits on plain sky, never on the hills. The band is as tall as its text: equal space above and below the title block, the hills right under it. The hills grow with window width.
- **Decks.** Title and "18 due today" on the band. A plain list: emoji tile · name and counts · **Study**. Tapping a row opens the deck. Due count is a bold accent pill; "Nothing due" is muted and the same height. "+ New deck" is a slim dashed row under the list. **Create** opens the card editor in the new deck at once; Esc leaves you on the deck page. Empty state: "No decks yet." with **Import from Anki**.
- **Deck.** Back link, emoji and name, "1,240 cards · 37 due". Toolbar row: search, **Add card**, **Study**, ⋯ (new sub-deck, move, rename, cover, new cards a day, Export, delete). **New cards a day** also has **Order of new cards**: **As added** or **Mixed** (ADR 0017). Table: Front · Back · Next review (right-aligned), rows open the card editor. A **Paused · 12** chip shows under the toolbar when there are paused cards. It filters the table, and then **Unpause all** sits beside it.
- **Paused cards.** Pausing never changes the schedule, so an overdue card is due at once when unpaused. It pauses one card, not its partner. A card paused in a review leaves the run. **Update it** leaves banki's paused state alone.
- **Undo import** (ADR 0017). A new import's result has a text button under its two buttons. It asks nothing: the file is still yours. It is not there after an update, or once a card of the import was reviewed.
- **History and Start again** (ADR 0017). In the action bar of the editor: **History**, then **Start again** (not on a new card), then Delete. History opens under the bar: date and rating, 5 newest, then **Show all**. No score and no chart. Start again asks nothing, because Undo gives the old schedule back. It closes the editor when nothing is typed, as Pause does.
- **Star.** Anki's card flag (ADR 0011). A star toggles on the corner of the card in Review (F), not in the header, which is full at phone width. The card has a 48px strip at the top for it, and only the face under the strip scrolls, so text never goes under the star. A phone on its side has no strip: the text keeps clear at the sides. Also **Star** in the editor, **Star** in the selection bar and F on a card row. A starred row has a small sun-coloured star after its front. Each change has a toast with **Undo**.
- **Tags.** A text field in the card editor, spaces between tags, also on the read-only sheet (**Save tags** shows after a change). **Tags** in the selection bar opens a sheet: add tags, or press a tag to take it off. Tags are not shown in the card rows.
- **Filters** (ADR 0011). **Starred**, **Often forgotten**, **Paused** and **Tags** in one row under the toolbar. A chip shows only when it finds something. **Tags** opens one list, with a search field over 8 tags; the chosen tag stands in the chip, and a press takes it off. **Study these · 12** is at the end of the row while a search or a filter shows cards that can be studied.
- **Done after Study these** says "That's all of them." **Back to deck** shows the same search and filters.
- **Selecting cards.** Nothing shows until you want it. A row shows a checkbox on hover or keyboard focus, on the left of the Deck table and on the corner of a phone row. From 760 to 1199px there is no room beside the column, so the box has a column of its own inside the table, and the text stands 40 in. On touch, a long press starts. Space selects, Shift+arrows extend, Ctrl+A takes every card that the search and the filter match, also the ones not read yet. With cards selected a press on a row selects it; Enter still opens it. Esc clears the selection first. A new search or filter starts with nothing selected.
- **Selection bar.** It takes the place of the search row, at the same height, so nothing jumps, and it stays in view when you scroll: ×, the count, Select all, Star, Tags, Move, Pause, Start again, Replace, Delete (on a phone in two rows). The actions are quiet buttons: seven outlines weighed more than the cards. Delete is last, in the danger text colour. It asks nothing, because Undo gives the cards back.
- **Progress** (ADR 0010). Also in the deck's ⋯ menu and in Ctrl+K. The band holds the title and the choice of deck. Then **Today** with three big numbers, and four panels, one idea each, two in a row on a wide window (2026-12-26): **Done**, **Due**, **Cards**, **Remembered**. Show, do not tell: titles are one word, and no sentence or note explains a chart. **Cards** has the big numbers of Today. With two stages or more there is also a bar of the started cards (peach, sun, teal), and each word has a dot in its colour. **Remembered** is not there under 20 reviews. A chart shows only the days that hold something, at least 7. With 10 bars or fewer, each has its number over it and its weekday under it, and there is no line over the chart and nothing to pick. Bars are accent on sand; the picked bar is in the text colour with a mark under it. No red, no streak, no goal. A day with nothing is just the base line, and a day with something stands at least 8px over it.
- **Settings** (ADR 0015). One page, no tabs. The band holds the title. Three panels like Progress: **Theme**, **Study** (How well to remember, Day starts at), which holds for every deck, and **New decks** (New cards a day, Play sound automatically), which is only how a new deck starts. Under them the buttons **Backup**, **About banki** and, on wide windows, **Keyboard shortcuts**. A group of choices is a row of chips; the picked one is filled. Each choice is saved at once.
- **Licences** (from About). The build reads the licence texts from the installed packages that are in the bundles (`app/licences.mjs`), so no list is kept by hand. A package with no licence file is named in the build output and in the text. The web build writes `licences.txt`, which the service worker keeps. `just android-release` bundles the phone app one more time to get the list (`mobile/scripts/gen-licences.mjs`). The licences of the Android native libraries are not in the list yet.
- **Choosing a deck.** One list for a card and for a deck (`shell/deck-picker.tsx`). A full name takes two lines at most, and the parents are cut only when it does not fit. The closed deck field of Progress and of Paste a list shows the name the same way. Paste a list uses the same sheet, with **New deck** as its first row. More than 8 decks: a search field. A move sheet moves on one press.
- **Moving decks.** **New sub-deck** and **Move deck** are in the deck's ⋯ menu. There is no drag and drop. Ctrl+K has no move command: you do it seldom, and it starts on the deck.
- **Export** (ADR 0013) is one row in the ⋯ menu. It opens a sheet with **Anki file**, **CSV file** and **Print**, so the menu does not grow.
- **Page to print** (ADR 0013): a plain page with no band and no nav, front and back in two columns. On paper it is black on white, also from dark mode, and a card does not split over two pages. 1,000 cards are on the page at a time. Its back link is the one of the other pages, with the deck's name. On screen, a formula wider than its column is made smaller, down to 70% of its size, and then scrolls. The progress page of a deck has the same back link. On a narrow screen the back of a card stands under its front; paper keeps the two columns.
- **Already in this deck** (ADR 0013): a quiet link on the line of the Front label, at the right, also for fill-the-blank cards. It moves nothing and never blocks Save. With typed text, the link asks before it leaves.
- **Find and replace** (ADR 0013): **Replace** in the selection bar. A sheet with the two fields, **Match capitals**, the first 3 changes and the count. One Undo.
- **Card editor.** An overlay (bottom sheet on phones): Front, Back, last seen and next review, **Save** and **Cancel**, and **Delete card** set apart, with an Undo toast.
  - What you type is what the card shows. A field with only text and line breaks opens as plain text. Save escapes it and writes `<br>`.
  - A field with other markup opens as its source, with one line about the tags and its images under it. That line takes the place of the next review line, to keep the words few.
  - A side can show the words of the deck's card template. Its text box holds the field only.
  - A side that is not one plain field has no text box: it shows as on the card, with "banki can't edit this side yet." The other side stays editable.
  - Save writes only the fields you changed. A field with no tags keeps its line breaks, also when it was typed before this rule.
  - Both fields grow with their text. An empty field is named only after you leave it or try to save, so the sheet does not jump while you type. So **Save** is never greyed out.
  - **Pause** is in the action bar of the editor, also on the read-only sheet. With nothing typed it closes the editor, like Delete. With typed text the editor stays open, so nothing is lost.
  - **Save** and **Cancel** stay at the bottom of a phone sheet or a desktop dialog while a long form scrolls. This is for every one with a row of dialog buttons. Two buttons of such a row stand at the right, 10rem each. The field with focus stays above the row. A row taller than a third of the screen (large text, say) scrolls with the rest. On a phone under 640px high, **Save and add another** is not in the row, so only Cancel and Save stay at the bottom.
  - A side with formatting shows under its source as the card shows it, small and quiet, and follows what you type. It has no play buttons.
  - **Discard this card?** for a new card, **Discard your changes?** for a card that exists: **Keep editing** is the accent button and has the focus. **Discard** is the danger style.
  - **Also ask back to front** is one checkbox on **Add card** only, with the box of the card lists. It stays as set while the editor is open for **Save and add another**, and starts off each time. It makes one two-way note (ADR 0003). A review keeps the two cards apart.
  - **Pictures.** Paste, drop, or the small button in the corner of a field. A picture is never shown as its tag: it is a small thumbnail under the field, with a ×. There is no toolbar.
    - Pictures at the start and end of a field are taken out of its text. A save writes them back there, each on its own line. A new picture goes at the end. A picture between words stays in the source view.
    - A drop beside the fields goes to the back. It never starts an import. A paste with text on the clipboard pastes the text only.
    - A picture with a longest edge over 1600px, or over 1 MB, is made smaller on the device: JPEG at 85%, PNG when parts are see-through, and PNG also for a PNG that stays under 1 MB. Smaller pictures, GIF and other moving pictures, and SVG stay byte for byte.
    - The file is named `paste-<SHA-1>.<ext>`, as Anki names a pasted picture. It is stored only when the card is saved, in the same transaction, so a cancel leaves nothing.
    - A side with only a picture is not empty.
  - **Sounds** (ADR 0014). A second small button in the corner of a field opens a box under it: **Record** and **Choose a file**. A sound at the start or end of a field is a small player with its file name and ×, not its mark. **Save** waits while a recording is not kept or thrown away. A closed editor stops the microphone first.
- **Import.** A large dashed drop zone with a small drawn box, "Drop your Anki deck (.apkg)" ("Choose…" on touch), **Choose a file**. Under it: "How do I export from Anki?" and "Find shared decks" (AnkiWeb). Errors show inside the zone. The result screen sits on the deck's scene: big counts, one short notes line, **Study now**.
- **Lists** (paste a list, or open a CSV). The drop zone stays the main thing on Import. Under it, the first quiet link is "Paste a list or open a CSV". A `.csv`, `.tsv` or `.txt` file that you drop or choose goes to the same screen.
  - One screen: the text field, **Open a file**, the first four cards with **Swap**, the lines that make no card, then deck, name and **Add N cards** (one row on wide windows). A file puts its text in the field, so you can correct a line there. The room over and under the text is a border, so a scroll does not cut a line at the box edge.
  - The result uses the scene of the import result: the title, one line ("6 cards added · 2 already there"), **Study now**, **Back to decks** and a quiet **Undo** (Z). Undo is on the screen and not in a toast, so it does not run out.
  - The text stays in the field when you leave the screen. It goes when the cards are added.
  - The field has focus only on a device with a mouse: a touch keyboard would cover **Open a file**.
  - **Separator.** banki finds it, it does not ask. A tab on half of the lines or more wins. Then the sign on the most lines: a semicolon or " - " (also an en or em dash), each on half of the lines, or a comma. A comma counts only on 8 lines of 10 that are not sentences, or in a `.csv` file. A `.csv` or `.tsv` file is never split at a dash. Quotes work as in CSV. A quote that is only part of the text stays.
  - **Columns.** The front is the first column. All other columns go on the back, one line each, so nothing is lost. Empty columns are left out.
  - **Column names.** A first line such as "Norwegian,English" or "Front;Back" is not a card. banki lists it with the lines that make no card.
  - **Text is text.** It is escaped as the editor does it. Only an Anki file with `#html:true` keeps markup.
  - **Anki text export.** banki obeys `#separator`, `#html`, `#tags`, `#tags column` and `#deck`. It keeps the guid, note type, deck and tags columns off the card. All cards go to the one deck that you choose (see `docs/research-apkg.md`, section 13).
  - **Twice.** A card with the same front and back as a card in the deck or its sub-decks is not added. The same applies to a line that is in the list two times.
  - **Undo** removes the cards that the list added, and the new deck if it is then empty. A card that you rated or edited since stays.
  - **Check first.** Before cards go in a deck that is here (a list, an Anki file from the deck page, **Update it**), you see which ones, and nothing is saved until you press the button. An Anki file shows the new cards, the changed ones with the old text crossed out, and the ones where only the progress is newer. The file is read again at the confirm, because the decks can change in between. A file that makes its own deck imports at once: **Undo import** takes it back.
  - **Rows of cards** (`card-rows.tsx`, and the card table of a deck on wide windows) are one group of soft rows with round outer corners, not a table with lines.
  - A file can be 2 MB at most.
  - **From a deck.** The deck page has **Import** between **Add card** and **Study** (I). It is the same screen with the deck as the back link and no deck field: the cards go in that deck. A list that you drop on a deck page goes there too.
  - **An Anki file there** puts all its new cards in that deck and makes no deck. Cards that banki has already stay in their deck and follow **Update it**. A `.apkg` that you drop on a deck page imports as usual.
- **Another tab.** When a second tab cannot have the decks, Decks shows "banki is open in another tab." and **Try again**, laid out as the "couldn't open your decks" state. Old decks that are not in the list get one note under it, with a button that saves them to a file. A tab that another one took the decks from, after it slept for example, changes to the same state.
- **Done for today.** On the scene: "<Deck> is done for today.", the run's count and time, when the next card is due, **Study <other deck> next**, **Back to decks** and **Study 10 more**.
- **A big collection.** The import result names 3 decks and then "and 28 more", so **Study now** is on the first screen of a phone. A long name wraps, and takes 2 lines at most on the result (3 with large text) and on Done. The cut of a name in a centred title is in the text (`shell/clamp.tsx`), so that the line with the "…" stands centred. In a button the name is cut with "…" and the words around it stay ("Study … next").
- **Imported decks** take turns with the 8 emoji, as they do with the covers.
- **A file with no progress** says so on its result: "6 cards · all new", then **Keep your progress next time**.
- **A deck that is gone** (an old link) has the band of Decks, "That deck isn't here." and **Back to decks**.
- **Cards banki cannot show** are in no due or new count and in no review (ADR 0003). The deck lists them and its sub-line says how many. A file with only such cards gets **Back to decks** as the main button.
- **Review header:** the count sits under the deck name, and every button is an icon, so the name has the room.
- **Wide band:** the drawing keeps its scale and shows more land to the left, so the sun is whole and the title sits on plain sky.
- **Review order and days.** As Anki: a learning card that is due comes first, then the other cards, then a learning card that is due within 20 minutes. A study day starts at 4 am local time (a choice in Settings), for due days, intervals and the FSRS memory. A rating button for a review shows whole study days.
- **Dialogs on phones** are bottom sheets with one 50/50 button row.

### Picture cards (ADR 0009)

- **In:** one quiet button in Add card, **Hide parts of a picture**. What you typed there goes to the title and the note.
- **Editor:** the picture takes the width of the sheet. Drag to draw a box, drag a box to move it. **Add box** and the arrow keys do the same without a pointer. **Add box**, **Remove box** and **Undo** are quiet buttons, on the left. The pencil of a picture card opens this editor, not a read-only sheet.
- **Boxes:** covered is sand, the asked one is sun yellow with "?", the opened one has a fjord frame (red is for errors). The same in light and dark: they lie on the picture.
- **Face:** title, picture, then on the answer the wavy rule and the note. The picture changes in place.

### Fill-the-blank cards (ADR 0016)

- **In:** **Hide this** under the front of Add card. Select words, press it or Ctrl+Shift+C.
- **The text keeps Anki's marks** (`{{c1::Oslo}}`). The field can then show every card as it is, also an imported one.
- **Under the field:** one row for each blank: number, words, **Hint**, and a button to remove the blank. Then how many cards come out of it, and which card goes. **Undo** takes back the last **Hide this** or removal.
- With a blank, the back is **Note on the answer**, and **Also ask back to front** and **Hide parts of a picture** go.
- The pencil of a cloze card opens the card editor, with the fields that the card shows.
- **Face:** as imported cloze cards.
- **Maths in one line of text** (card rows, search hits, toasts) is in plain signs, in the font of the line: "A = πr²", "x = (−b ± √(b² − 4ac))/(2a)". It is not drawn: a fraction does not fit a row, and a cut formula reads as another one. A formula that signs cannot say stays as its source. See ADR 0007.
- **A blank with a hint in plain text** (lists, search, CSV, print) has brackets, as Anki shows it: "Oslo is the capital of [country]." The card face shows the hint with no brackets.

## Phone app

Native screens that copy the web at phone width: top bar, bottom tabs, landscape band, sheets, the same words.

- Colours and sizes come from `tokens.css` through the generated theme. The `color-mix()` colours are worked out there too.
- The drawings have no grain or wobble: the phone has no SVG filters.
- **Review** has the web's header at phone width: the deck's emoji and name with the cards left under it, Undo (only after a rating), the pencil and ×. The card face is the web's card face: the same sizes, fit, pictures, play buttons and maths.
  - **A finger is not a key.** A tap less than 400ms after the card changed does nothing. So two fast taps rate one card, and two fast taps on **Show answer** do not rate. A tap while a rating is saved does nothing too.
  - A save that fails shows the web's line with **Try again**, and the card stays.
  - Undo shows the toast of the web, and the card comes back with its answer.
  - The pencil opens the card editor over the card. A sound stops. After the edit, the card shows the new text, with its answer if it was shown. A card that was paused or deleted leaves the run.
  - **Undo** on the toast of a delete or a pause brings the card back to the run, question side up, also from Done. The web brings the card back to the deck only.
  - When the app comes back to the front, the card and the next times are read again. A study day can have started at 4 am.
  - **Done for today** is as on the web: the sun is down, the title and one line, and the buttons under them, full width.
  - The system's buttons at the bottom are light over dark grounds and dark over light grounds.
  - A toast lies on the scene, clear of the header, as on the web. With large text the deck's name takes two lines, not a cut.
  - **Type the answer** is as on the web. The field is over **Show answer**. It does not take the focus by itself: the keyboard comes on a tap. With the keyboard open there is no drawing, and the card takes the room that is left.
  - **Read aloud is not on the phone.** `expo-speech` gives a voice's name, language and quality, but not whether it needs a network. So banki cannot promise that card text stays on the phone. The deck menu item is **Type the answer**, and a deck keeps the languages that the web saved.
  - The star is on the corner of the card, on a strip of its own, as on the web.
- **Card editor on the phone.** It does what the web editor does with stars, tags, blanks, picture cards, history and Start again. **Hide this** hides the selected words. In a picture card a finger draws a box or moves one. There are no arrow keys, and as on the web no handles to size a box: remove it and draw it again.
- A tap on a deck opens its Deck screen: search, **Add card**, **Study**, the **Paused** chip and the card rows of the web at phone width. The list is virtual and reads 100 cards at a time. The play button on a deck row studies at once.
- The card editor and the deck dialogs are bottom sheets. A sheet stands on the keyboard, and a toast shows over it. Android back closes the keyboard, then the sheet (which asks before it drops typed text), then the screen.
- **Cancel** and **Save** of the card editor stay at the bottom of the sheet, over the keyboard, and **Save and add another** over them. On a screen under 640 px high, large text counted, only **Cancel** and **Save** stay, and **Save and add another** scrolls with the fields, as on the web.
- A tab label is one line. Large text grows it only as far as a quarter of the bar holds.
- The keyboard comes up for a new card, a new deck, a new name and new cards a day. An old card opens without it, so the whole card is in view.
- The emoji of a cover are four in a row, as on the web at phone width.
- **Search in every deck** is a field on Decks, under the band. The web has Ctrl+K for this. The phone shows the decks and cards of the command menu in place of the deck list, and a card opens in the editor over Decks. A field, not a button: one press less, and it says what it finds.
- **A long press selects** cards, and then a press selects too. The bar of the web takes the place of the search field and the buttons, at their height, and stays at the top when you scroll. Android back clears the selection first. One quiet line, "Hold a card to select it.", shows until the first long press.
- **Pictures in the card editor:** two small buttons in the corner of a field, the photo picker and the camera. Two buttons, so there is no menu between. The rules of size, format and name are the web's (`app/src/shell/picture-rules.ts`), and the picture is stored with the card. Android's photo picker needs no permission. The camera permission is asked for on the first press of the camera button.
- **Choosing a deck** is the same sheet with other content, not a sheet on a sheet. A search field shows with more than 8 decks, as on the web.
- Backup is a sheet over the screen you are on, as on the web.
- **Progress** is a tab, and **Settings** is the round button of the top bar, as on the web. Settings has no tab of its own.
- **Theme:** the choice goes to `Appearance.setColorScheme`, so the app, its sheets and the card face follow it. It is kept by `expo-sqlite/kv-store`, outside the decks (ADR 0015).
- **Selection bar:** quiet buttons, three to a row, and Delete in red, as on the web. It has no Replace.
- **Filters:** the chips of the web, and **Study these**. The filters stay while the deck screen is open.
- **Charts** on Progress take a finger: press or slide to pick a day.
- **Drawings:** the sun is in front of the hills (behind them only when it is down), and no path dot shows under the moon. A drawing that is cut at its sides keeps the house on the left.

## Building

- Behaviour from React Aria Components (keyboard, focus, menus). Restyle it fully; it must never look stock.
- One-job libraries: sonner (toasts), vaul (drawers), cmdk (command menu). Don't hand-build these.
