# SQLite store: wa-sqlite in a Web Worker

Decided 2026-12-18.

banki keeps all data on the device (see ADR 0001). The engine needs one store that works the same in tests, in the browser and later on phones.

- **SQLite everywhere.** The engine talks to a small `Store` interface (`run`, `all`). SQLite is behind it.
- **Browser:** wa-sqlite, with the OPFS file pool, in a Web Worker. Data stays after a reload. The wasm is inlined in the build, so the app also opens from `file://`.
- **Tests:** the same wa-sqlite, in memory, in Node. Tests and app run the same SQLite.
- **Media:** images and sound go in the same database as blobs. One file to back up, no second store to keep in step.
- **No OPFS** (for example `file://`, or a second tab that cannot get the file handles): the worker falls back to memory. Decks then show "Decks aren't saved in this window.", so the user knows.

## Alternatives

- **sql.js:** the same SQLite as wasm, but it keeps the whole database in memory and has no file store of its own. We would have to write the whole file to storage on every change.
- **IndexedDB:** no SQL. The scheduler and the Anki import need joins and counts, and we would have to build them by hand. It would also be a second engine on phones.
