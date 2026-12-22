# banki on Android: plan

Date: 2026-12-18. Scope: Expo variants only (owner: "probably wanna use expo?", and ADR 0001 already says "Phones (later): Expo with SQLite, like Boardsesh").

> **Update (2026-12-18, see #17):** the owner chose native screens (A), phone v1 = import, review and backup/restore, and **iPhone first** through TestFlight, built on GitHub Actions macOS runners (no Expo account). Android stays the local test loop.

## Recommendation

**Expo, with a native React Native shell, the engine on expo-sqlite, and card faces in one Expo DOM component.**

- **Engine: reused as is.** It is pure TS behind `Store` (`run`/`all`/`batch`/`close`). A new `ExpoStore` maps these to expo-sqlite. Import and backup already take an `openFile(bytes?)` hook; expo-sqlite has the two calls it needs (see sources).
- **Data: a real SQLite file in the app's own storage**, not WebView storage. expo-sqlite: "The database is persisted across restarts of your app." No OPFS, no "memory fallback" on the phone.
- **Shell: rebuilt in React Native** (about 2,400 lines of TSX today, all DOM: react-aria, vaul, sonner, cmdk). The phone needs a touch design anyway: the web shell is built for the keyboard at a desk.
- **Card faces: one `'use dom'` component** reusing `CardContent` + DOMPurify. Anki cards are HTML and CSS, so a web view is needed for them in any native shell. AnkiDroid does the same: its reviewer shows cards in a WebView.
- **Same stack as hivelog** (Expo, expo-sqlite, expo-router, jest-expo). One set of tooling and one flake pattern for both apps.

### Why not the other Expo variants

- **Whole app as DOM components:** fastest first slice, but Expo itself says DOM components are "less optimal than native views", "slower to parse and start up than optimized Hermes bytecode", can't take `children` or nested function props, and frames them as a step for "incremental migration", not a whole-app answer. The engine would still sit on the native side behind an async bridge, so the bridge work is the same and the UI stays a squeezed desktop layout.
- **Plain react-native-webview with the web build:** same as above, minus Expo's bridge helpers. If wa-sqlite + OPFS stayed inside the WebView, the decks would live in WebView storage. Capacitor's docs warn: "the OS will reclaim local storage from Web Views if a device is running low on space." (They note IndexedDB can be marked persisted on Android; OPFS support in Android WebView looks present from about v109 per MDN data, but I could not confirm it from a first-party source.) Not good enough for the user's progress.

### Non-Expo, one line each

- **Capacitor:** nothing beats Expo here; same WebView-storage risk unless you add a community SQLite plugin, at which point it is Expo's design with less tooling.
- **Tauri 2 mobile:** needs Rust + NDK + Android Studio setup on top; no gain on Android. Keep Tauri for desktop only, as ADR 0001 says.

## Facts, with sources

| Point | Source and quote |
|---|---|
| expo-sqlite keeps data | docs.expo.dev/versions/latest/sdk/sqlite — "The database is persisted across restarts of your app." |
| Blobs | same — "Use Uint8Array to pass binary data to the database" |
| Backup and package reading | same — `serializeAsync()`: "Serialize the database as Uint8Array."; `deserializeDatabaseAsync()`: "Given a Uint8Array data and deserialize to memory database." |
| Transactions | same — "Only queries that run within the scope function passed to `withExclusiveTransactionAsync()` will run" in the transaction. Use this for `batch`, not `withTransactionAsync` ("not exclusive and can be interrupted"). |
| DOM components | docs.expo.dev/guides/dom-components — "re-exports a wrapped `react-native-webview` behind the scenes"; props "sent over an asynchronous bridge"; "Function props cannot return values synchronously." |
| File import (picker) | docs.expo.dev/versions/latest/sdk/document-picker — result has `uri`, `name`, `size`; `copyToCacheDirectory` "may impact performance for large files". |
| Read bytes | docs.expo.dev/versions/latest/sdk/filesystem — `File.bytes()` "Retrieves byte content of the entire file." `Paths.document`: "safe from being deleted by the system". |
| Share sheet in and out | docs.expo.dev/versions/latest/sdk/sharing — `shareAsync`: "Sharing local files by URI works on Android and iOS". Receiving: `android.singleShareMimeTypes`, `useIncomingShare()`, but "This functionality is currently experimental." |
| Audio | docs.expo.dev/versions/latest/sdk/audio — source can be "a local file path"; Android, iOS, Web. |
| crypto | docs.expo.dev/versions/latest/sdk/crypto — `randomUUID()` V4; `digest` takes `BufferSource`, has `SHA-1`. |
| TextDecoder | docs.expo.dev/versions/latest/sdk/encoding — on native "Only the UTF-8 encoding is supported." (engine's `backup.ts` uses `latin1` for the magic check: compare bytes instead.) |
| Local builds, no EAS | docs.expo.dev/guides/local-app-development — `npx expo run:android` builds "using your locally installed Android SDK"; `--variant release` builds "are not signed". Sign with our own keystore in Gradle. |
| Android SDK in nix | nixpkgs `doc/languages-frameworks/android.section.md` — `androidenv.composeAndroidPackages`; "includeNDK specifies that the Android NDK bundle should be included."; "accepted for you if you set accept_license to true"; "`ANDROID_HOME` should point to the Android SDK."; "If you are running the Android Gradle plugin, you need to export GRADLE_OPTS to override aapt2". |
| F-Droid | f-droid.org/docs/Inclusion_Policy — "Library dependencies must be built from source or provided in a trusted Maven repo."; Play Services/Firebase forbidden; "Apps which fail to rebuild ... will receive a rejection." Expo ships prebuilt Android modules by default since SDK 53; `EXPO_USE_PRECOMPILED_MODULES=0` forces source builds (docs.expo.dev/guides/prebuilt-expo-modules). F-Droid fit for Expo apps is not confirmed by a first-party source: test it, don't promise it. |
| Play | support.google.com/googleplay/android-developer/answer/6112435 — "There is a US$25 one-time registration fee." answer/14151465 — new personal accounts "must run a closed test for their app with a minimum of 12 testers" "opted in continuously for at least 14 days". |
| AnkiDroid | github.com/ankidroid/Anki-Android: Kotlin app; backend is a JNI bridge to Anki desktop's Rust code (ankidroid/Anki-Android-Backend); reviewer cards render in a WebView (forums.ankiweb.net threads). So: native shell + web view for card HTML is the Anki precedent too. |

## Per point (chosen design)

| Point | How |
|---|---|
| Reused | Whole engine (import, FSRS, backup, schema, migrations, tests). `CardContent` + sanitizing inside the DOM component. Copy from `docs/design/content.md`. Tokens (values, not the CSS file). |
| Rebuilt | Shell screens in RN: Decks, Review, Done, Import, Backup. Later: Deck table, editor. Toasts/sheets with RN libraries. |
| Persistence | `banki.db` in the app's files dir via expo-sqlite. Gone only on uninstall or "Clear storage". Backup is the same SQLite file as on web, so files move between phone and web. |
| Import | Document picker (`*/*`; Android often mislabels `.apkg`) → `File.bytes()` → engine importer. Share sheet "Open with banki" later (experimental API). |
| Backup | `serializeAsync` copy → write to cache → `shareAsync` (save to Drive, Files, mail). Restore via picker. |
| Audio | Anki `[sound:]` → engine gives the blob → write to cache file → expo-audio. Tap to play from the DOM component through an async native action. |
| Keyboard | Touch first. Space/1–4 on a hardware keyboard is a nice-to-have later. |
| Build on Linux | Flake devShell: JDK 17, `androidenv.composeAndroidPackages` (platform, build-tools, NDK, cmake), `ANDROID_HOME`, `GRADLE_OPTS` aapt2 override, `accept_license`. `just android` = `npx expo run:android` on a USB device (simplest) or an emulator from the same flake. No EAS account needed. |
| Publish | Signed APK on GitHub Releases first (like hivelog). Play later (US$25 once, 12 testers × 14 days). F-Droid later, after a source-only build test. |
| Size | Not measured. Expect a few tens of MB (RN + Hermes + SQLite). Measure in slice 1, don't guess in docs. |
| Effort (estimate, owner review time; agents build) | Slice 1: 4–6 h (flake + Android SDK is the risky part). Phone v1 (slices 1–6): several weeks of part-time work. |

## Risks to check in slice 1

- Hermes: engine uses `TextDecoder("latin1")`, `crypto.subtle.digest`, `crypto.randomUUID`. Swap to byte compare and expo-crypto behind a tiny `platform` hook in the engine.
- Big imports run on the JS thread (unzip, zstd, planning). The importer already yields (`setTimeout`) and reports progress; check a 1,000+ card deck stays responsive.
- `FileStore.file()` is sync; expo `serializeAsync` is async. Make it `Promise<Uint8Array>` in the engine (web side just wraps).
- Metro and code outside the app folder: point Metro at the shared engine (watchFolders) or move the engine to an npm workspace package.

## Decisions for the owner (yes/no)

1. **Should the phone app get its own touch-first design (tap to flip, big rate buttons, no keyboard hints), not the web layout squeezed?** Recommend: **yes**.
2. **Is phone v1 = import, review, backup/restore only (card editor, deck table and search come after)?** Recommend: **yes**.
3. **Ship first as a signed APK on GitHub Releases, Play and F-Droid later?** Recommend: **yes** (Play's 12-tester rule needs people; F-Droid fit is untested).

Lead decides (not for the owner): repo layout, app id (`org.workshop.banki`, like hivelog), router (expo-router), libraries.

---

## Draft ADR

File: `docs/adr/0004-android-app-expo.md` (0001–0003 are taken).

```md
# Android app: Expo shell, same engine, SQLite file

Decided <date> by the owner.

banki on phones runs the same engine as the web app (see ADR 0001). Android comes first.

- **Expo with a React Native shell.** The phone gets its own screens, made for touch. The web shell stays for the browser and desktop.
- **The engine is shared, not copied.** It runs on the phone as it is. Only the store under it changes.
- **Store: expo-sqlite.** A small `ExpoStore` gives the engine `run`, `all`, `batch` (an exclusive transaction) and `close`. Import and backup open a second SQLite in memory, as on the web. The data is one SQLite file in the app's own storage. It stays until the app is removed.
- **Card faces in one DOM component** (`'use dom'`). Anki cards are HTML and CSS, so they need a web view. The same sanitizing as on the web runs there. The rest of the app is native.
- **Files:** import with the system file picker; backup and export with the system save dialog (Android) or the share sheet (iOS). The backup file is the same as on the web, so it moves between phone and browser.
- **Build on Linux with nix.** The flake gives the Android SDK, NDK and JDK. Local Gradle builds, no Expo cloud account.
- **Ship:** a signed APK on GitHub Releases first. Play and F-Droid later.

## Alternatives

- **The web build in a web view** (Expo DOM for the whole app, react-native-webview or Capacitor): the least new UI, but the decks would sit in web view storage, which the OS can clear when space is low, and the desktop layout does not suit a phone.
- **Tauri 2 on Android:** adds Rust and the NDK to the build and gives nothing over Expo here. Tauri stays for desktop.
- **Native Kotlin, like AnkiDroid:** a second engine in a second language. ADR 0001 rules it out.
```

---

## Tickets (tracer-bullet vertical slices)

Each slice ends on a real device or emulator. Each has tests (jest-expo for the shell, the existing vitest suite for the engine).

1. **Slice 1: open, import a fixture, review one card, survive a restart.**
   - Flake: Android SDK (androidenv), NDK, JDK 17, `ANDROID_HOME`, `GRADLE_OPTS` aapt2; `just android`.
   - `mobile/` Expo app (expo-router, expo-sqlite), engine shared from the web app (Metro watchFolders).
   - Engine prep: `FileStore.file()` async; byte compare for the backup magic; crypto through a small hook (expo-crypto on phone).
   - `ExpoStore` + its test against the engine's store contract.
   - One screen: "Import" (document picker) → bundled fixture `.apkg` path for the test → one card front, tap → back, Good.
   - Done when: kill the app, open it, the deck and the rated card's new due date are still there. Record APK size.
2. **Slice 2: Decks and Review, real.** Decks list with due/new counts; Review with flip and 4 ratings; Done for today; undo last rating. Card face in the `'use dom'` component with sanitizing and images.
3. **Slice 3: Import, full.** Progress, Cancel, result counts, all error lines from the PRD, "already here" dialog. Check a large deck keeps the UI alive.
4. **Slice 4: Backup and restore.** Share-sheet export, picker restore with confirm, last-backup line. Round trip with a web backup file.
5. **Slice 5: Sound.** `[sound:]` play button and auto-play on show, via expo-audio.
6. **Slice 6: Signed release APK.** Keystore outside git, release build in nix, GitHub Release, short install note in README. Try `EXPO_USE_PRECOMPILED_MODULES=0` build to see if F-Droid is in reach.
7. **Later:** open `.apkg` from the share sheet; card editor; Deck table and search; engine moved to an npm workspace package; hardware keyboard keys; Play closed test; iOS (needs a Mac or a cloud build, so not now).

Design step before slice 2: a short phone design pass (touch layout of Decks and Review in the "Low sun" look), per `docs/design/DESIGN.md`.
