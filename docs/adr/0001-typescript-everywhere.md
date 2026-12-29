# TypeScript everywhere, offline first

Decided 2026-12-18 by the owner.

banki is offline first: every device runs the whole engine (Anki import, scheduler, storage). So one engine in one language that runs on every device:

- Web: React + Vite, SQLite in the browser.
- Desktop: Tauri around the web app.
- Phones (later): Expo with SQLite, like Boardsesh.
- No hosted backend. banki works with no account. Sync between devices goes through a server that the person runs, with a login there (ADR 0018).

Go was the owner's first wish. It was dropped because the engine would need WebAssembly in the browser and separate bindings on phones, which is extra work on every device.
