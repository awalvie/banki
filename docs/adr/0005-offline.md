# Install and offline: a small service worker of our own

Decided 2026-12-21.

A hosted banki must open with no server. It must also never run a mix of old and new files.

- **Secure context only.** The page adds the manifest and the worker from JS, on `https` and `localhost`. `file://` and plain `http` stay as they are.
- **No Workbox.** The build writes `dist/sw.js`: `app/src/pwa/sw.js` plus a list of the built files, their SHA-256 and a version made from them. SQLite's wasm and the store worker are inside the main script, so they are in the list. The maths code and fonts (ADR 0007) are files of their own, and they are in the list too. The `.woff` fonts are not: each such browser reads `.woff2`.
- **All or nothing.** The worker checks each file against its hash. One wrong or missing file drops the new version, and the old one stays. The next visit tries again.
- **The page changes only when the user says.** A new version waits, and the toast says "New version ready." **Reload** switches to it. No toast during a review or in the card editor.
- **Two tabs.** **Reload** in one tab switches the worker for both, but reloads only that tab. The other tab keeps its files and its toast until its own **Reload**. Old files go when a page loads and it is the only open window.
- **Never cached for long.** The server sends `Cache-Control: no-cache`, and the page registers the worker with `updateViaCache: "none"`. The app looks for a new version on each load, and when it comes back to the screen.
- **Install.** **Install banki** shows in About and in the command menu only when the browser offers it. An iPhone has no offer, so About says how. A Home Screen web app keeps its data apart from Safari ([WebKit](https://webkit.org/tracking-prevention/)), so it also says "Install first, then import."
- **Test:** `just offline`.

## Alternatives

- **Workbox:** a large runtime dependency for one list and two event handlers.
- **`skipWaiting` on install:** an open page would get new files under old code.
