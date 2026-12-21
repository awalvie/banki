# SQLite store: wa-sqlite in a Web Worker

Decided 2026-12-18.

banki keeps all data on the device (see ADR 0001). The engine needs one store that works the same in tests, in the browser and later on phones.

- **SQLite everywhere.** The engine talks to a small `Store` interface (`run`, `all`). SQLite is behind it.
- **Browser:** wa-sqlite, with the OPFS file pool, in a Web Worker. Data stays after a reload. The wasm is inlined in the build, so the app also opens from `file://`.
- **Tests:** the same wa-sqlite, in memory, in Node. Tests and app run the same SQLite.
- **Media:** images and sound go in the same database as blobs. One file to back up, no second store to keep in step.
- **No OPFS** (plain `http` on a host that is not `localhost`, a browser with no sync access handles, or storage refused with `SecurityError`): the worker uses IndexedDB (wa-sqlite `IDBBatchAtomicVFS`, async build, mode `idb`). It keeps decks and media (blobs in the same database) after a reload. Plain `http` has no `navigator.locks`, so `store/locks.ts` adds a stand-in that locks inside one worker, and `store/tab-lock.ts` lets only one tab hold the decks (see below).
- **Only a browser with no OPFS gets IndexedDB** (decided 2026-12-22). OPFS files open in one worker at a time. Before, any OPFS failure fell back to IndexedDB, so a second tab showed another, empty banki. Now the worker holds the web lock `banki-store` for as long as it lives. A worker that cannot get the lock, or gets `NoModificationAllowedError` from OPFS (a tab with an older banki), tries again for about two seconds. Then the page says "banki is open in another tab." Any other OPFS failure shows "banki couldn't open your decks."
- **Decks already in IndexedDB beside OPFS** (an older second tab, or a browser that got OPFS later). At each start with OPFS, the worker looks for the `banki` database (`store/stray.ts`):
  - OPFS has no decks: the worker copies the IndexedDB decks to OPFS in one transaction.
  - Both have decks: banki does not join them. It shows the OPFS decks, says that some decks are not in the list, and gives the others as a backup file. A restore of that file replaces what is in the list, so back that up first.
  - The copy fails (for example, no room): the same offer.
  - banki never deletes the IndexedDB database, because an older tab can still write to it. A mark in it stops a second copy or a second offer until its decks change.
- **No IndexedDB either** (for example some `file://` pages): the worker falls back to memory. Decks then show "Decks aren't saved in this window.", so the user knows.
- **Plain `http`: one tab holds the decks** (decided 2026-12-22). Without this, two tabs that write at the same time lose data with no error: in a test, both tabs saved 150 rows each and only 169 of the 300 stayed.
  - **The owner** is one record in the `blocks` store of the `banki` database. It adds no store and no version, so an older banki can read the database.
  - **The fence.** Each write transaction on the database reads the owner first. If the record names another tab, the transaction aborts. The check and the write are one transaction, so no timer and no clock takes part.
  - **Takeover.** A new tab asks the owner over `BroadcastChannel` and waits 1.5 seconds. An answer: the new tab says "banki is open in another tab." No answer: it writes its own name, only if the record did not change in between. So of two tabs that start at once, one wins.
  - **The answer** comes from a small worker of its own (`store/tab-answer.ts`). The store worker can be busy with a long import. A browser that puts a tab to sleep stops its workers, but the page can still get messages, so the page does not answer.
  - **No wait after a reload or a close:** the page writes its name to `localStorage` on `pagehide`. After a crash, the next tab waits the 1.5 seconds.
  - **A tab that lost the decks** gets no answer from its store any more and shows the same line. It checks when it wakes, when a new owner says so, and after each store request.
  - **Guaranteed:** after a tab takes over, the old tab commits nothing to the database, also when it slept in the middle of a write (SQLite then rolls that write back, as after a crash). banki reports a write as saved only if it was committed while the tab owned the decks.
  - **Not guaranteed:**
    - A tab with a banki from before this change does not read the owner. Close or reload old tabs once.
    - A tab that does not answer in time loses the decks, also when it is only very slow. Its data stays safe. Text that is typed but not saved is lost.
    - A tab that sleeps in the middle of a transaction can hold IndexedDB. The new tab then says "another tab" after 4 seconds, until the browser wakes or ends the old tab.
    - A write that committed just before a takeover can show as not saved, although it is.
- **Backup is a SQLite file.** The worker copies the decks, notes, cards, review rows and media into a new in-memory database with the same schema, marks it (`application_id` = "bank") and hands over the file. No zip and no manifest: SQLite already holds the schema version (`user_version`) and the mark, media is already compressed, and the file opens in any SQLite tool. Restore reads the file in its own in-memory SQLite, brings an older schema up to date with the normal migrations, then replaces all data in one `batch` transaction. A file that is not a backup, comes from a newer banki or is damaged changes nothing. A deck that is deleted but still inside its Undo time is left out.
- **Import runs in the store worker.** It reads the package in a second in-memory SQLite there, then writes through the store's `batch` in one transaction. The main thread only sends the bytes (moved, not copied), gets progress back and can send a cancel. A cancel before the write, or any error, leaves no data.

## Alternatives

- **sql.js:** the same SQLite as wasm, but it keeps the whole database in memory and has no file store of its own. We would have to write the whole file to storage on every change.
- **IndexedDB:** no SQL. The scheduler and the Anki import need joins and counts, and we would have to build them by hand. It would also be a second engine on phones.

## Security policy

The built page has a content security policy in a `<meta>` tag (`vite.config.ts`), as a second wall behind the HTML cleaner: it loads nothing from another host. A meta policy works on plain `http` and from `file://`. The dev server has none. An SVG image goes to the screen as a `data:` address: a `blob:` address has banki's origin, so an SVG opened from it in a new tab could run scripts.
