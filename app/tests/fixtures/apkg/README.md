# apkg fixtures

Real Anki files. Do not edit by hand. Rebuild with `just fixtures` (needs nix), or one set with `just fixtures hard`.

- Maker: `../build_apkg_fixtures.py`. It uses Anki's own Python package (`nixpkgs#anki`, 26.09.4) and libfaketime for a fixed clock.
- **Export time:** 2026-12-01 10:00 UTC. **Collections made:** 2026-09-01 08:00 UTC. Time zone Europe/Oslo (`creationOffset` -120).
- Reviews happen on fixed days before the export time. Scheduler v3, no learning steps, so one Good makes a review card.
- "Due" below is days from the export day. Negative means overdue.
- `manifest.json` has every card as real Anki reads it: deck, type, queue, interval, due, `s` and `d`. Anki made those numbers by importing the file.
- A rebuild gives the same cards and dates, but new note GUIDs and ids, so the bytes change.

Words are from `docs/design/content.md`. "Basic" set: huske, kanskje, selvfølgelig, å glede seg til, vanskelig.

| File | How made | Imports as |
|---|---|---|
| `basic-new.apkg` | Basic set, SM-2, default export (`anki21b`, zstd) | 5 cards. huske due +15 (ivl 23). kanskje -7, selvfølgelig -7 (1 lapse). 2 new. 6 review log rows |
| `basic-legacy.apkg` | Same deck, "Support older Anki versions" (`anki21`) | Same 5 cards and dates |
| `basic-no-scheduling.apkg` | Same deck, "Include scheduling" off | 5 new cards, empty review log |
| `sm2-new.apkg` | FSRS off, longer log: Hard, Again, Easy | huske +65 (ivl 77), kanskje -8, selvfølgelig 0, å glede seg til -2, vanskelig new. No `s`/`d` |
| `fsrs-new.apkg`, `fsrs-legacy.apkg` | FSRS on, same reviews | huske +94 (s 102.5178, d 2.097), kanskje +1 (s 8.1855, d 8.362), selvfølgelig +1 (s 8.2956, d 1.0), å glede seg til -1 (s 2.3065, d 2.118), vanskelig new |
| `cloze.apkg` | Cloze type, 2 notes | 3 cards. Note 1 has c1 (reviewed, -5) and c2 (new). Note 2 has c1 (new) |
| `reversed-and-typein.apkg` | "Basic (and reversed card)" x2, "Basic (type in the answer)" x2 | 6 cards. Reversed notes give ord 0 and 1. One type-in card reviewed (-6) |
| `image-occlusion.apkg` | Image Occlusion type from pylib, one image, 2 masks | 2 new cards, 1 image file |
| `media.apkg` | One PNG in a field, one WAV as `[sound:huske.wav]`, one card with `<img src="mangler.png">` (file does not exist) | 3 new cards, 2 media files. `mangler.png` is not in the zip |
| `subdecks.apkg` | Decks `Norsk::Verb` (3) and `Norsk::Substantiv` (3), exported from `Norsk` | 6 new cards in 2 sub-decks |
| `suspended.apkg` | Basic set, huske suspended, kanskje in a filtered deck "Øving", whole collection exported | 5 cards. huske queue -1, due +15. Anki puts the filtered card back in its home deck on export, so it comes in as a normal card (-7) |
| `collection.colpkg`, `collection-legacy.colpkg` | Same collection as `suspended.apkg`, full collection export (new and legacy) | 5 cards. kanskje is still in deck "Øving" (`odid` set, real due in `odue`, due -7). Two decks plus Default. This is the only file with a filtered-deck card |
| `reimport-v1.apkg`, `reimport-v2.apkg` | One saved deck, two histories. Same GUIDs and note type ids | v1: huske +19 (ivl 28), kanskje -8, 3 new. v2: huske -24 (older progress), kanskje text "perhaps" (newer), selvfølgelig -1 reviewed. Anki "update if newer" after v1 then v2: kanskje text is "perhaps", huske stays +19, selvfølgelig stays new (Anki never updates existing cards) |
| `resched-v1.apkg`, `resched-v2.apkg` | Basic set, exported two times. No review between them. "å glede seg til" is reviewed 6 days before export. In v2 it is moved to deck "Flyttet" and flagged, kanskje is reset (Forget), selvfølgelig gets "Set due date" 30 | v2: å glede seg til same schedule, newer `mod`. kanskje new, manual log row with factor 0. selvfølgelig due +30, manual log row |
| `moved-v1.apkg`, `moved-v2.apkg` | Deck "Verb" (3). In v2, "å spise" is moved to a new deck "Adjektiv", which also has 2 new cards | v1: 3 new cards. v2: 5 new cards in 2 decks |
| `same-guid.apkg` | Two notes, the second one given the GUID of the first (Anki itself does not do this) | 2 new cards |
| `hard.apkg` | Deck "Hard cards": long front, long answer, wide PNG, code, list, table, one long word, long cloze. The walk reviews it | 8 new cards, 1 media file |
| `not-a-deck.txt` | Plain text | Error: not an Anki file |
| `cut-off.apkg` | First half of `basic-new.apkg` | Error: broken zip |

## Facts the files showed

- Legacy `.apkg` made by Anki 26.09 has no `rollover` in `col.conf`. Use the default 4. The legacy `.colpkg` does have `rollover` 4.
- All files have a `meta` entry. New: version 3 (`collection.anki21b`). Legacy: `collection.anki21`. Every file also has a dummy `collection.anki2`.
- A filtered-deck card only survives in a `.colpkg`. An `.apkg` export restores it to its home deck.
- Image occlusion cards are cloze-style: field 1 holds `{{c1::image-occlusion:rect:...}}`.
