<p align="center">
  <img src="docs/banki-mark.svg" alt="banki" width="112">
</p>

<h1 align="center">banki</h1>

<p align="center">Flashcards that work offline. Bring your Anki decks, progress and all.</p>

<p align="center">
  <img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-555?style=flat-square" alt="AGPL-3.0-or-later">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
</p>

<p align="center"><img src="docs/screenshots/decks-wide.png" alt="The deck list" width="900"></p>

<table>
  <tr>
    <td width="70%" align="center"><img src="docs/screenshots/review-wide.png" alt="Reviewing a card"><br><sub>Review</sub></td>
    <td width="30%" align="center"><img src="docs/screenshots/review-phone.png" alt="Reviewing a card on a phone"><br><sub>On a phone</sub></td>
  </tr>
</table>

## Why

Anki's scheduler is great. The app around it feels old. banki keeps your decks and your review history, and gives them a calmer place to live. No account, no server, nothing leaves your device.

The name? **b**etter **anki**.

## What you can do

- **Import from Anki.** Drop in an `.apkg` or `.colpkg` file. Your cards, images, sounds and review history come across, and your intervals pick up where Anki left off.
- **Review** with FSRS, the scheduler modern Anki uses.
- **Organise** decks into sub-decks.
- **Add and edit** basic cards. Cloze cards show fine but can't be edited yet.
- **Back up** everything to one file, and restore it on any browser.
- **Export a deck back to Anki** as an `.apkg`, with progress and media. It needs Anki 2.1.50 or newer.
- **Use the keyboard** for everything. Press `?` to see the keys, or `Ctrl+K` for the command menu.

## Not there yet

- Sync between devices
- Editing cloze cards
- A phone app (the web app works on phones in the meantime)

## Where your decks live

In your browser, on your device. banki has no server and never sends your data anywhere.

That also means clearing your browser's site data deletes your decks, so make a backup now and then. The Backup tab shows a dot when you have changes since the last one.

## Run it yourself

You need [Nix](https://nixos.org/download) with flakes turned on.

```sh
nix run github:awalvie/banki   # serve the app on http://localhost:8080
```

Set `PORT` to pick another port. To work on the code:

```sh
nix develop   # shell with everything you need
just dev      # run the app with live reload
just check    # type-check, test and build
```

## Thanks

banki reads decks made by [Anki](https://apps.ankiweb.net/), by Damien Elmes and many contributors. Scheduling comes from [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs). banki is a separate project, not part of Anki.

## Licence

[AGPL-3.0-or-later](LICENSE)
