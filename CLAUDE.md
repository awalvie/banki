# banki

An open source, offline-first flashcard app that imports Anki decks with their progress.

## Commands

- Dev shell: `nix develop`. Run node and npm only inside it.
- App: `just install`, `just dev`, `just build`, `just check` (type-check, tests and build). `dev`, `build` and `check` run `npm ci` first when the lock file changed.
- While you work: `just quick` checks only what your change can break. It starts no browser: `just quick --ui` does. Once, at the end: `just full` runs every check, but not one that passed on the same files before (`just full --force` runs all). `just land` uses `just full`. CI runs everything. Both take turns with other worktrees, and run one check at a time, at low priority, on a quarter of the threads (`CHECK_CPUS` changes it). See `app/tests/checks.mjs`.
- Serve the built app: `nix run` (banki's own server in `server/`, port 8080, or set `PORT`; sends `Cache-Control: no-cache`). `BANKI_DATA` turns on logins and sync (ADR 0018). Deploy: the owner's dotfiles build `packages.default` in Docker.
- Server (`server/`, Node 22, no npm packages, no build step): `just check-server` type-checks and tests it. Use `import type`, `.ts` endings, and no enums or parameter properties: Node strips the types.
- Land a branch: `just land <branch> <issue>`. Deploy: `just deploy`.
- UI work: run `just audit`; bugs that are universal go into uicheck's `CATALOG.md` with a check. `app/tests/walk.mjs` drives every screen, in the three modes the owner meets (secure, plain-http IndexedDB, plain-http memory). A new screen needs a state there, in a part that also works alone.
- `just offline`, `just tabs` and `just sync` drive a real browser: work with no network; two tabs, storage and the security policy; two devices on one login.
- `just audit` and `just shots` run in parallel on a free port (`app/tests/ui.mjs`), so several worktrees can run them at once. At most 3 browsers run at once, 4 with `--quick` (`UI_JOBS` changes it). `just audit --quick` uses phone and desktop, light, default mode. After a small change, check only the parts it touches: `just audit --quick --only sync,list` (names: `PARTS` in `walk.mjs`).
- `just shots`: one PNG per screen and a contact sheet per viewport in `shots/`. Look at every sheet at full size before you hand over UI work.
- Android app (`mobile/`, Expo, shares `app/src/engine`): `just check` also type-checks and tests it; `just check-mobile` does only that. `just android` (debug APK), `just android-release x86_64` (APK with the JS inside). These two use `nix develop .#android`.

## Conventions

- TypeScript everywhere, offline first: see `docs/adr/0001-typescript-everywhere.md`.
- Design: follow `docs/design/DESIGN.md`. Progress through the design steps is in `docs/design/PROGRESS.md`.
- Components read only the semantic tokens in `app/src/styles/tokens.css` (`--bg`, `--accent`, ...). No raw hex outside that file.
- Behaviour comes from react-aria-components, restyled. Use sonner, vaul and cmdk for toasts, drawers and command menus.
- Fonts are bundled with @fontsource. Never load them from Google.
- Real content only: sample text comes from `docs/design/content.md`.

## Gotchas

- After `app/package-lock.json` changes, update `npmDepsHash` in `flake.nix`: set it to `lib.fakeHash`, run `nix build`, and copy the hash it prints.
- Data lives in the browser: OPFS in a secure context (`https` or `localhost`), IndexedDB on plain `http` (a tailnet host name, say). Memory only when both fail. One tab holds the decks: a second tab says so (a web lock with OPFS, `store/tab-lock.ts` on plain `http`). See ADR 0002.
- `app/vite.config.ts` uses `base: './'`, a classic deferred script and no `crossorigin`, so `app/dist` opens from `file://`.
- `file://` may not keep data: if IndexedDB fails there, the page falls back to memory and shows "Decks aren't saved in this window." To test that data survives a reload, use `just dev` or serve `app/dist` over http.
- Nix ignores files git does not know. Run `git add -N` on a new file before `nix develop` or `nix flake check` needs it.

## Agent skills

### Issue tracker

GitHub Issues on awalvie/banki, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the root, plus `docs/adr/`. See `docs/agents/domain.md`.

## Rules

- While you work, run `just quick`. Before you finish a change, run `nix fmt`, then `just full` once (CI runs every check).
- Review against `CODING_STANDARDS.md`.
- Record each design or product decision in `docs/design/DESIGN.md` or an ADR when you make it, not only in chat.
- After a change, update the docs it touches. Leave other sections alone.
- Write docs, comments and copy in ASD-STE100 Simplified Technical English.
