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

# Export every fixture deck with banki, then read the files with real Anki (needs nix)
verify-export:
    #!/usr/bin/env bash
    set -euo pipefail
    out=$(mktemp -d)
    (cd app && EXPORT_DIR="$out" npx vitest run src/engine/export.test.ts)
    lib=$(nix build 'nixpkgs#anki^lib' --no-link --print-out-paths)
    PYTHONPATH=$(echo "$lib"/lib/python3*/site-packages) \
    nix shell nixpkgs#python3 -c python3 app/tests/fixtures/verify_export.py "$out"/*.apkg
    rm -r "$out"

# uicheck: shared UI checks. Change this one line to switch to `github:awalvie/uicheck`.
uicheck := env("UICHECK", "path:/home/awalvie/code/lamp/uicheck")

# Check the UI: static checks, then browser checks if uicheck.json has a server and urls
audit:
    #!/usr/bin/env bash
    set -euo pipefail
    rc=0
    nix run {{uicheck}}#static -- . || rc=1
    if [ -f uicheck.json ] && grep -q '"urls"' uicheck.json && grep -q '"server"' uicheck.json; then
        nix run {{uicheck}}#audit -- uicheck.json || rc=1
    fi
    exit $rc

# Shoot every screen into shots/: one PNG per state and a contact sheet per viewport
shots:
    nix run {{uicheck}}#shots -- uicheck.json
