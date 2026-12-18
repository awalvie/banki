# Install app dependencies
install:
    cd app && npm ci

# Install only when the lock file is newer than node_modules
[private]
deps:
    cd app && if [ ! node_modules/.package-lock.json -nt package-lock.json ]; then npm ci; fi

# Run the app in dev mode
dev: deps
    cd app && npm run dev

# Build the app into app/dist
build: deps
    cd app && npm run build

# Type-check, test and build
check: deps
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
