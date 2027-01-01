<p align="center">
  <img src="docs/banki-mark.svg" alt="banki" width="112">
</p>

<h1 align="center">banki</h1>

<p align="center">Offline flashcards that import your Anki decks, progress and all.<br><b>b</b>etter <b>anki</b>.</p>

<p align="center">
  <img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-555?style=flat-square" alt="AGPL-3.0-or-later">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
</p>

<p align="center"><img src="docs/screenshots/phones.png" alt="Decks, a card with its answer, and the card editor on a phone" width="760"></p>

<p align="center"><img src="docs/screenshots/desktop.png" alt="The deck list on desktop" width="760"></p>

## What it does

- Imports Anki decks (`.apkg`, `.colpkg`) with media and review history, and can undo it
- Adds words to a deck, or makes a new one, from a pasted list, a CSV, a text export or an Anki file. Shows the cards before it adds them
- Reviews with FSRS
- **Known** sends a card you already know away for 6 months
- Type the answer, and read cards aloud with a voice of your device (web)
- Sub-decks, and moving cards and decks
- Shows what is coming and how well you remember
- Adds and edits basic cards, one way or back to front too
- Makes and edits fill-the-blank (cloze) cards, as Anki's Cloze type (web)
- Maths and chemistry formulas
- History of a card, and starting it again
- Stars, tags and filters, and a review of just the cards you filter
- Pictures in cards: paste, drop or choose
- Sound and video: plays by itself if you like, slower speed, record or add sound (web)
- Hides parts of a picture: one card per box, as Anki's image occlusion
- Backs up and restores everything as one file
- Exports decks back to Anki (2.1.50+), or as CSV
- Prints a deck
- Finds any deck, card or command with Ctrl+K, and has keyboard shortcuts for the rest (web)
- Finds and replaces text in many cards, and says when a card is there already
- Works offline, data stays on your device. No account needed
- Installs as an app (from `https` or `localhost`)
- Syncs your devices through your own server, with a login (see [Sync](#sync))

## Not yet

- Phone app

## Run

```sh
nix run github:awalvie/banki   # http://localhost:8080, set PORT to change
nix develop && just dev        # develop
```

## Sync

Sync is off until you give the server a data folder. banki has no hosted server: you run your own.

```sh
BANKI_DATA=~/banki-data nix run github:awalvie/banki
BANKI_DATA=~/banki-data nix run github:awalvie/banki -- password <name>   # new password for a login
BANKI_DATA=~/banki-data nix run github:awalvie/banki -- restored          # after you put back a backup, before the start
```

- `BANKI_DATA`: the folder for logins, decks and media. Back it up while banki is stopped
- `BANKI_SIGNUP=off`: no new logins. Until then, all who can open the address can sign up
- **Plain `http`: the password can be read on the way.** Use `https`, or an encrypted network such as a tailnet
- Behind a proxy: keep the `Host` header, and send `X-Forwarded-Proto` and `X-Forwarded-For`

## Thanks

[Anki](https://apps.ankiweb.net/) and [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs). banki is not part of Anki.

## Licence

[AGPL-3.0-or-later](LICENSE)
