# banki

An open source, offline-first flashcard app that imports Anki decks with their progress.

## Commands

- Dev shell: `nix develop`. Run node and npm only inside it.
- App: `just install`, `just dev`, `just build`, `just check` (type-check, tests and build). `dev`, `build` and `check` run `npm ci` first when the lock file changed.
- Serve the built app: `nix run` (Caddy, port 8080, or set `PORT`; sends `Cache-Control: no-cache`). Deploy: the owner's dotfiles build `packages.default` in Docker.
- Format: `nix fmt`
- Check: `nix flake check` and `just check` (CI runs both on push and PR)
- UI work: run `just audit`; bugs that are universal go into uicheck's `CATALOG.md` with a check. `app/tests/walk.mjs` drives every screen, in the three modes the owner meets (secure, plain-http IndexedDB, plain-http memory). A new screen needs a state there.
- `just shots`: one PNG per screen and a contact sheet per viewport in `shots/`. Look at every sheet at full size before you hand over UI work.

## Conventions

- TypeScript everywhere, offline first: see `docs/adr/0001-typescript-everywhere.md`.
- Design: follow `docs/design/DESIGN.md`. Progress through the design steps is in `docs/design/PROGRESS.md`.
- Components read only the semantic tokens in `app/src/styles/tokens.css` (`--bg`, `--accent`, ...). No raw hex outside that file.
- Behaviour comes from react-aria-components, restyled. Use sonner, vaul and cmdk for toasts, drawers and command menus.
- Fonts are bundled with @fontsource. Never load them from Google.
- Real content only: sample text comes from `docs/design/content.md`.

## Gotchas

- After `app/package-lock.json` changes, update `npmDepsHash` in `flake.nix`: set it to `lib.fakeHash`, run `nix build`, and copy the hash it prints.
- Data lives in the browser: OPFS in a secure context (`https` or `localhost`), IndexedDB on plain `http` (a tailnet host name, say). Memory only when both fail. See ADR 0002. On plain `http`, `navigator.locks` is missing, so `store/locks.ts` stands in: use one tab there.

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

- Before you finish a change, run `nix fmt`, `nix flake check` and `just check`.
- Commit only when asked.
- Use Conventional Commits: `type(scope): summary`.
- After a change, update the docs it touches. Leave other sections alone.

## Writing

For docs, comments, commit messages and replies:

- Use ASD-STE100 Simplified Technical English (the `simple-english` skill).
- Use Orwell's rules: cut every word you can, use the short plain word, use the active voice, no jargon or stock phrases when an everyday word works.
