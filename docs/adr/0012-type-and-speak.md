# Type the answer, and read aloud

Decided 2026-12-22 (issue #42). The phone app has Type the answer (issue #47) but not read aloud: `expo-speech` cannot tell a voice on the device from one that sends the text to a server. To read aloud there needs a small native module that asks Android (`Voice.isNetworkConnectionRequired`).

## Options of a deck

- **Four values:** type the answer, the language of the front, the language of the back, sound by itself. All off at first.
- **One column,** `deck.study_options`, as JSON. null means "as the deck above". A top deck with null has them off.
- **A sub-deck with its own options keeps them.** Options that are equal to those of the deck above are saved as null, so the sub-deck follows again. No switch for this.
- **A card uses the options of its own deck,** also in a review of the parent. A moved deck takes the options of its new parent, if it has none of its own.
- A backup holds the column. An older backup restores with it empty. An Anki export does not hold it: Anki has no place for it.

Alternative: the deck in review decides. Then one card could ask in two ways, and a parent "Languages" could not have Norwegian and French under it.

## Type the answer

**Anki** (ankitects/anki at fd8bcb46cefe):
- The outer filter `type` keeps the modifiers `cloze`, `nc` and `ci` (`rslib/src/template_filters.rs` L37-L38 and `type_filter`, L172-L178).
- The answer is the named field. With `cloze`, it is the words of the clozes with the card's number (`qt/aqt/reviewer.py` `typeAnsQuestionFilter`, L707-L756; `rslib/src/cloze.rs` `extract_cloze_for_typing`, L468-L481: joined with ", ", and one only when all are the same).
- An empty field gives no box.
- Both texts are compared in NFC, the field as one line of plain text (`rslib/src/typeanswer.rs` `strip_expected`, L142-L148). `nc` leaves combining marks out (L257-L280). Anki minds capitals unless the card says `ci`.

**banki** (`engine/compare-answer.ts`, `engine/sides.ts`):

| Card | Compared with |
|---|---|
| Template with a type box | That field, or the words of its cloze. The switch does not matter. |
| Cloze card, switch on | The words of its blank |
| Other card, switch on | The first line with words of the back |

- **No field** when the answer is only a picture, a sound or maths, has maths in that line, is over 500 characters, or the field of the type box is empty.
- **First line.** A list import puts other columns on the back, one line each. They are notes, not the answer.
- **Letter by letter,** by grapheme (the phone has no `Intl.Segmenter`, so there a simple rule joins a letter with its marks, skin tone and joined emoji), after NFC and trim. Capitals and repeated spaces do not count, and curly quotes are straight ones. "a" for "å" is a mistake, unless the card says `nc`. `ci` changes nothing.
- **What shows** (2026-12-22): the card already shows the answer, so a right answer is only "✓ Right", and a wrong one is only the typed line. A wrong letter is struck through. A hyphen stands for each missing letter, as in Anki (`to_tokens` in `typeanswer.rs`, the `insert` arm). Where wrong letters stand for missed ones, only the extra missed ones get a hyphen. A screen reader also hears the answer. When the back leaves the asked field out, the answer stands under a wrong line.
- **The typed text is never stored.** It goes with its card. banki does not pick a rating.
- The field has spelling help off: it would give the answer away, and some browsers send the text to a server to check it.

## Read aloud

- The browser's `speechSynthesis`, **only voices with `localService === true`.** Other voices send the text to a server. Each utterance gets such a voice, never the browser's default (`shell/speech.ts`, tested).
- The language of a voice is what you choose, from the voices on the device. **banki suggests none:** no card says its language for sure.
- A side gets a button when it has a language, a voice for it, words to say, and no sound file of its own. Maths and pictures are not said. A blank is a pause.
- A card asked back to front (the second card of a two-way note) has the two languages the other way round. A cloze card is one sentence: both its sides use the language of the front.
- **Play sound automatically** (on at first since 2026-12-26, as in Anki; before that it was off): each side once when it shows. A deck where the options were saved keeps its own choice. A failure of a sound that starts by itself gives no message: the play button gives it. A side with sound files plays them instead, in order (ADR 0014), also with no language or no voice. So the switch is there with no voice.
- With no voice on the device and no saved language, the dialog has no language lists: they would hold "Off" only.
- Speech stops on the next card, on leaving Review, for the editor, and when a sound plays.
- Voices can load late (Chromium): the screen listens for `voiceschanged`.

## Anki's `{{tts}}` tags

Left as before: such a card is one banki cannot show. To map them is not cheap. A side can be the spoken field only, so it would have no words and needs a voice to be a card at all, and the flag "can show" would depend on the device.
