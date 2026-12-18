<p align="center">
  <img src="docs/banki-mark.svg" alt="banki" width="112">
</p>

<h1 align="center">banki</h1>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-555?style=flat-square" alt="AGPL-3.0-or-later">
</p>

<p align="center">Open source, offline-first flashcards. Import your Anki decks with their progress.</p>

<p align="center">
  <a href="#what-works">What works</a> &nbsp;|&nbsp;
  <a href="#not-yet">Not yet</a> &nbsp;|&nbsp;
  <a href="#your-data">Your data</a> &nbsp;|&nbsp;
  <a href="#run-it">Run it</a> &nbsp;|&nbsp;
  <a href="#keys">Keys</a>
</p>

<p align="center"><img src="docs/screenshots/decks-wide.png" alt="The deck list" width="900"></p>

<table>
  <tr>
    <td width="70%" align="center"><img src="docs/screenshots/review-wide.png" alt="Reviewing a card"><br><sub>Review</sub></td>
    <td width="30%" align="center"><img src="docs/screenshots/review-phone.png" alt="Reviewing a card on a phone"><br><sub>Review on a phone</sub></td>
  </tr>
</table>

banki keeps what is good in Anki, the scheduler, and drops the old shell. Bring your decks. Your review history comes with them.

## What works

- **Import** `.apkg` and `.colpkg` files, with review progress and media. A bar shows the progress, and you can cancel.
- **Review** with the FSRS scheduler. Intervals carry over from Anki.
- **Sub-decks**, as a tree.
- **Cloze cards** show correctly. They are read-only.
- **Add and edit** basic cards.
- **Back up and restore** all your data as one file.
- **Export a deck to Anki** (`.apkg`, with its sub-decks, progress, review log and media). It is the new package format that Anki writes when "Support older Anki versions" is off. Anki 2.1.50 or later reads it: Anki's manual says backups made with 2.1.50 do not import into older versions, and the same change brought this format (`docs/research-apkg.md` section 2). We could not find the version number for `.apkg` itself in the Anki source.
- **Keyboard first**: one key for each action, and a command menu on Ctrl+K.

## Not yet

- No sync.
- No accounts.
- Export writes only the new Anki file format. Old Anki versions cannot open it.
- No cloze editing.
- Web only. No phone app.

## Your data

Decks stay in your browser. banki has no server and sends nothing. The data lives in the browser's private file store (OPFS). To save data, the page must run on `https` or `localhost`. Opened from a file, banki works but forgets everything on reload, and says so.

Back up often. Clearing site data in your browser deletes your decks.

## Run it

```sh
nix develop      # dev shell
just dev         # run the app
just build       # build into app/dist
just check       # type-check, test and build
nix run          # serve the built app on port 8080
```

Set `PORT` to change the port: `PORT=3000 nix run`.

## Keys

`?` lists all keys.

| Key | Does |
|---|---|
| `Ctrl+K` | Command menu |
| `Space` | Show the answer |
| `1` to `4` | Rate the card |
| `Z` | Undo the last rating |
| `E` | Edit the card |
| `N` | Add a card |
| `I` | Import |
| `Esc` | Leave |

## Built with

TypeScript, React, [react-aria-components](https://react-spectrum.adobe.com/react-aria/components.html), Vite and SQLite (wa-sqlite) in a web worker.

## Thanks

banki reads [Anki](https://apps.ankiweb.net/) decks. Anki is by Damien Elmes and its contributors. The review scheduler is FSRS, through [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs). banki is not part of Anki.

Design docs are in [docs/design/](docs/design/DESIGN.md).

## Licence

[AGPL-3.0-or-later](LICENSE)
