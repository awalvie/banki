# banki

An open source, offline-first flashcard app that imports your Anki decks with their progress.

Early days: the design system and the first components exist. No working app yet.

## Develop

```
nix develop      # dev shell
just install     # app dependencies
just dev         # run the app
just check       # type-check and build
nix fmt          # format
nix flake check  # run checks
```

Design docs live in `docs/design/`. Start with `DESIGN.md`.
