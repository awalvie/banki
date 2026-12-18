# Install app dependencies
install:
    cd app && npm ci

# Run the app in dev mode
dev:
    cd app && npm run dev

# Build the app into app/dist
build:
    cd app && npm run build

# Type-check and build
check:
    cd app && npx tsc --noEmit && npm test && npm run build

# Rebuild the .apkg test fixtures with real Anki (needs nix)
fixtures:
    #!/usr/bin/env bash
    set -euo pipefail
    lib=$(nix build 'nixpkgs#anki^lib' --no-link --print-out-paths)
    ft=$(nix build 'nixpkgs#libfaketime^out' --no-link --print-out-paths)
    PYTHONPATH=$(echo "$lib"/lib/python3*/site-packages) \
    FAKETIME_LIB="$ft/lib/libfaketime.so.1" \
    nix shell nixpkgs#python3 -c python3 app/tests/fixtures/build_apkg_fixtures.py
