# Phone app: Expo shell, same engine, SQLite file

Decided 2026-12-18 by the owner (issue #17).

banki on phones runs the same engine as the web app (see ADR 0001). The first release is for iPhone, through TestFlight. Android is the local test loop on Linux and a second target.

- **Expo with a React Native shell.** The phone gets its own screens, made for touch. They look like the web at phone width. The web shell stays for the browser and desktop.
- **The engine is shared, not copied.** It runs on the phone as it is. Only the store under it changes. Pure helpers from `app/src/shell` (words, counts, dates) are shared too.
- **Store: expo-sqlite.** A small `ExpoStore` gives the engine `run`, `all`, `batch` and `close`. `batch` uses `BEGIN` and `COMMIT` on the one connection: an exclusive transaction would open a second one, without the settings the engine needs. Import and backup open a second SQLite in memory, as on the web. The data is one SQLite file in the app's own storage. It stays until the app is removed.
- **No worker.** Import runs on the screen's thread. The engine waits for the progress callback, so the phone can draw the count and hear **Cancel**.
- **Card faces in one DOM component** (`'use dom'`). Anki cards are HTML and CSS, so they need a web view. The same sanitizing as on the web runs there, and the same card styles and fit rules (`shell/card.css`, `card-sides.tsx`, `use-card-fit.ts`). The rest of the app is native.
- **The card page can read no file and use no network** (issue #22). The page sets a content security policy: only data URLs load, and no script of the page runs after the start. Expo's web view lets a page read the app's files and has no switch for that, so the policy is what stops it. A script cannot take a policy away.
- **Expo's web view, not react-native-webview.** react-native-webview can turn file access off, but it writes the first props of a DOM component into the page as a JavaScript template string. Card text with a backtick or `${...}` would then break the page or run as code. It also gives the props to the page too late sometimes, and the card stays blank.
- **Pictures and sounds go into the web view as data URLs.** The page asks the app for one name of the deck's media at a time, so no copy of a file is made on disk. A picture loads when its card shows, a sound when you press play. The web view plays the sound with the web's player, so no audio module is needed. A file of some megabytes is one long string in memory for that time.
- **A web view that the system closed is replaced** by a new one, which draws the card again. Ratings are in the database already.
- **expo-navigation-bar** makes the buttons of the system's bottom bar follow the theme. React Native has no call for this. Its contrast layer is off, because it was light grey under the dark app.
- **Metro gets one React.** Shared files in `app/src` that import React resolve their packages from the phone app (`metro.config.js`).
- **Card face fonts:** the card face is a web page inside the app, and Metro does not pack the files behind a `url()` in its CSS. `mobile/metro.config.js` writes the fonts into one stylesheet as `data:` URLs.
- **Files:** import and restore with the system file picker. A picked file goes to the cache, is read, and the copy is deleted. The backup file is the same as on the web, so it moves between phone and browser.
- **Saving on Android:** backup and export use the system's save dialog (`ACTION_CREATE_DOCUMENT`). The share sheet does not say if anything was saved, and banki must never say "Backup saved." when nothing was. No Expo module has this dialog: `expo-file-system` can only pick a folder, so the user could not name the file and a closed dialog would look like any error. `mobile/modules/save-file` is a small Kotlin module of our own, with no new dependency. It writes the file, reads it back, compares, and deletes a file that did not come out whole.
- **Saving on iOS:** the share sheet, which says when it was closed. The shared copy is deleted 10 minutes later, or at the next start.
- **A database that cannot be opened:** the backup is checked in full on an empty database first. Only then does banki move the broken file away and restore into a new one.
- **Version 1:** import, review, backup and restore, export. The card list and editor came after it (issue #36).
- **Pictures for a card: Expo's own modules.** `expo-image-picker` opens Android's photo picker (no permission) and the camera app. `expo-image-manipulator` makes a big picture smaller and turns it the way its camera says. The rules are the web's (`app/src/shell/picture-rules.ts`). A phone app cannot read pixels, so it reads the saved PNG to find see-through parts (`mobile/src/png.ts`). The app asks for the camera only when you press the camera button. The picker module would also add the microphone and storage permissions: `app.json` blocks what banki does not use.
- **No DOM outside the card face.** The field rules of the editor (`field-text.ts`) are the web's. The phone gives them a reader for HTML entities from the `entities` package (plain JavaScript). The words of a card row are made by patterns, not by a parser (`mobile/src/card-text.ts`).
- **Builds, no Expo account.** Android builds with nix and Gradle on Linux. iOS builds run on GitHub Actions macOS runners: `expo prebuild`, `xcodebuild`, then fastlane uploads to TestFlight. The signing keys live in GitHub secrets. No iOS build has run yet.

## Alternatives

- **The web build in a web view** (Expo DOM for the whole app, react-native-webview or Capacitor): the least new UI, but the decks would sit in web view storage, which the OS can clear when space is low, and the desktop layout does not suit a phone.
- **Tauri 2:** adds Rust to the build and gives nothing over Expo here. Tauri stays for desktop.
- **Native Kotlin, like AnkiDroid:** a second engine in a second language. ADR 0001 rules it out.
