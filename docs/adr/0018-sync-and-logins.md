# Sync and logins, on the server that serves banki

Decided 2026-12-29. The owner studies on a phone and a computer, and each showed its own decks. This changes ADR 0001 ("no accounts"): a login is there for sync, and only on a server that a person runs. There is still no hosted banki.

## What a person gets

- banki works with no login, as before. A login adds one thing: the same decks on each device.
- A login is a name and a password on this server. Each login has its own decks. No email.
- Each device keeps a full copy and works offline. It sends and gets changes when it can reach the server.
- A server with no data folder (`BANKI_DATA` not set), a static host and `file://` have no sync. banki then shows nothing about it.

## Logins

- **Sign up** is open to everybody who can open the address. `BANKI_SIGNUP=off` closes it. A new login sees no other person's decks.
- **Password:** 8 characters or more, kept as scrypt with its own salt. Compare in constant time. A wrong name and a wrong password give the same answer and take the same time.
- **Too many tries:** after 10 wrong passwords for a name or an address in 15 minutes, the server answers 429. When the other end is a private address (a proxy or Docker), the address is the last one in `X-Forwarded-For`.
- **Session:** a random 256-bit token in a cookie (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` on https). The server keeps only its SHA-256. It ends after 180 days with no use.
- **Change the password:** needs the old one, and ends the other sessions.
- **Delete the login:** needs the password, and deletes its decks from the server. The device keeps its copy.
- **Forgotten password:** the person who runs the server runs `banki password <name>`. It reads the new password from the terminal, never from the arguments.
- **Plain http:** the password is readable on the way, unless the network is encrypted (a tailnet is). The docs say so.
- **Other sites:** every request that writes needs the header `X-Banki: 1` and, when the browser sends `Origin`, the same host. The server sends no CORS headers.

## Decks on the device and a login

- **Sign in on a device with decks that belong to no login:** banki first saves a backup file, then adds the decks to the login.
- **Sign in on an empty device:** the decks of the login come in.
- **Sign out:** banki syncs, then removes the decks from the device, because the next person must not get them. If it cannot sync, it says what would be lost and asks first.
- The local store keeps the id of its login. Decks of one login never go to another one.
- **A session that ended:** the decks stay and work. banki asks for the password again, for the same login only.

## How changes travel

The server is simple: it keeps the newest version of each row and knows no flashcard rules. All merging is in the engine, so the web app and the phone app share it and tests can run it.

**A row** is `{ kind, key, seq, changed, deleted, data }`. `seq` counts up for each login. `changed` is the device's time of the change, in UTC ms.

| kind | key | data |
|---|---|---|
| `deck` | `deck.uid`, new and random | the deck, its parent as a uid |
| `note` | `guid` | text, tags, note type |
| `card` | `guid/ord` | deck uid, place, pause, star, dates |
| `schedule` | `guid/ord` | the schedule columns |
| `review` | `guid/ord/reviewed_at/kind` | one answer |
| `setting` | name | value |

Not sent: `shows`, `shown_rules` and `pending_cleanup`, which each device works out.

**The device** notes each changed row in `sync_row`, by triggers, so no write can forget to. The triggers do nothing with no login, and nothing while a sync writes. The notes and the change are in one transaction.

**One sync:**

1. Get every row after the last `seq`, in pages, into a waiting table.
2. Merge and write them in one transaction. If a person changed something since the read, start this step again.
3. Send the changed rows. Each says which `seq` it was made from. The server takes a row only if that is still its newest. If not, start at 1.
4. A sent row stops being "changed" only if it did not change again on the way.

A sync that stops anywhere can start again. The same request twice does no harm.

## Merge rules

- **Changed on one side:** that side.
- **Deck, note, card, setting, changed on both:** the newest `changed`. A tie: the greater JSON text, so that all devices choose the same.
- **Reviews:** all of them stay, from both sides. An undone rating goes on both.
- **Schedule, changed on both:** take the first answer that only one side has. Start from the schedule in its `before`, and give all the answers after it again, in order of time, by the same scheduler. `cram` rows change nothing, a `reset` row makes the card new, and a `known` row gives the schedule of ADR 0019. If only one side has answers of its own, its schedule wins. If neither has, the newest does.
- **Deleted on one side, changed on the other:** the newest wins. If the change wins, the device that has the row sends all that it needs again: deck, note, card, schedule and reviews.
- **A deck in its Undo hour** is a deck with `deleted_at`. A card changed after that time brings the deck back.
- **Two moves that make a loop of decks:** the deck that moved last goes to the top.
- **Two sub-decks with one name in one deck:** the one with the greater uid gets "(2)".
- **First sign-in with decks on both sides:** decks match by full name, notes by `guid`, cards by `guid` and `ord`. So the same Anki file on two devices gives one set of decks.

## Details of the merge

Decided while the engine was built, so that all devices get the same result.

- A `schedule` row also has `seen`: the times of its last 32 answers. It says which answers that schedule knows.
- Answers given again follow the rules of a new answer. So a second answer on one day, on a card that is not due, does not move the card (ADR 0011). An answer from Anki has no `before`: then the newest schedule wins.
- An edit of the text brings a deleted card back only when the note has no other card. A card comes back only while this device or the server still has its data. A delete that all devices know stays.
- A new card waits until its schedule is here. While a row waits, the deck and the note above it are not deleted.
- A deck that is deleted for good has the time of the first delete, not the time of the purge.
- An Undo of a deck delete counts as a change of all that is in the deck, just after the delete. So it wins over a device that dropped the deck for good before it heard of the Undo, and a later change still wins over the Undo. The same is true when a changed card brings a deck back.
- A delete is never stamped before the last change of the row that it deletes, also on a device with a slow clock.
- A device that has no data of a deleted card keeps newer answers on it waiting, until a device that has the card brings it back.
- A restore gives a deck of the file the uid of the deck here with the same full name. A row that this device never got stays after a restore.
- A file of more than 100 MB stays on its device.

## Pictures and sound

- The bytes travel apart from the rows, by SHA-256, after the cards. A card can be studied before its picture is there.
- A login can read only the bytes that it sent itself. To know the hash of another person's file is not enough.
- A device asks for the names that its notes use and that it does not have. It sends its files before the notes that use them.
- **One name, two files:** the first on the server keeps the name. The other device gives its file a new name (as an import does) and changes its notes.
- A device cleans up its own unused files. That is not a change, and does not travel.

## When

- At the start, when the page comes back to the front, when the network comes back, a few seconds after a change, and each minute while banki is open.
- **During a review** banki sends, and gets only the pictures and sound that miss. New rows come in when the review ends, so a card never changes under a person's hand.
- A restore replaces the decks on every device. The question before it says so.

## The server

- One Node process, TypeScript, no packages from npm: `node:http`, `node:sqlite`, `node:crypto`. It takes the place of Caddy and serves the same files with the same headers.
- One SQLite file and one folder of media in `BANKI_DATA`.
- `GET /api/hello` gives `{ banki: 1, format, server, signup, user }`. A new `server` id, or a `seq` lower than the device has seen, means that the server lost data: the device then sends everything again.
- **After an older copy of the data folder is put back:** run `banki restored` before the server starts. It gives the server a new id. Without it, one device can push `seq` past what a second device saw before that one looks, and the second then never learns of the loss. A marker row from each device would show it with no command, but it is more protocol for a rare event.
- `format` is a number. A device with an older format does not sync, and asks for a reload.

## Alternatives

- **The backup file as the unit of sync:** the last device to write would drop the reviews of the other.
- **Anki's sync server:** it would need Anki's whole collection format on the device, and it cannot hold banki's own settings.
- **A CRDT library:** a big dependency for rules that fit on this page.
- **Rules in the server:** the phone app would need them too, so there would be two copies.
