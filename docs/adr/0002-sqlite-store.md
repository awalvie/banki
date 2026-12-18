# SQLite store: wa-sqlite in a Web Worker

Decided 2026-12-18.

banki keeps all data on the device (see ADR 0001). The engine needs one store that works the same in tests, in the browser and later on phones.

- **SQLite everywhere.** The engine talks to a small `Store` interface (`run`, `all`). SQLite is behind it.
- **Browser:** wa-sqlite, with the OPFS file pool, in a Web Worker. Data stays after a reload. The wasm is inlined in the build, so the app also opens from `file://`.
- **Tests:** the same wa-sqlite, in memory, in Node. Tests and app run the same SQLite.
- **Media:** images and sound go in the same database as blobs. One file to back up, no second store to keep in step.
- **No OPFS** (plain `http` on a host that is not `localhost`, or a second tab that cannot get the file handles): the worker uses IndexedDB (wa-sqlite `IDBBatchAtomicVFS`, async build, mode `idb`). It keeps decks and media (blobs in the same database) after a reload. Plain `http` has no `navigator.locks`, so `store/locks.ts` adds a stand-in that locks inside one worker: use one tab there.
- **No IndexedDB either** (for example some `file://` pages): the worker falls back to memory. Decks then show "Decks aren't saved in this window.", so the user knows.
- **Backup is a SQLite file.** The worker copies the decks, notes, cards, review rows and media into a new in-memory database with the same schema, marks it (`application_id` = "bank") and hands over the file. No zip and no manifest: SQLite already holds the schema version (`user_version`) and the mark, media is already compressed, and the file opens in any SQLite tool. Restore reads the file in its own in-memory SQLite, brings an older schema up to date with the normal migrations, then replaces all data in one `batch` transaction. A file that is not a backup, comes from a newer banki or is damaged changes nothing. A deck that is deleted but still inside its Undo time is left out.
- **Import runs in the store worker.** It reads the package in a second in-memory SQLite there, then writes through the store's `batch` in one transaction. The main thread only sends the bytes (moved, not copied), gets progress back and can send a cancel. A cancel before the write, or any error, leaves no data.

## Alternatives

- **sql.js:** the same SQLite as wasm, but it keeps the whole database in memory and has no file store of its own. We would have to write the whole file to storage on every change.
- **IndexedDB:** no SQL. The scheduler and the Anki import need joins and counts, and we would have to build them by hand. It would also be a second engine on phones.
