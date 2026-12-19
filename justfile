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

# Stop if the audit port is taken: the audit would test whatever runs there, not this app
[private]
port-free:
    #!/usr/bin/env bash
    set -euo pipefail
    port=$(grep -o '"baseUrl": *"[^"]*"' uicheck.json | grep -o ':[0-9]*"$' | tr -dc 0-9)
    if ss -ltn "sport = :$port" | grep -q LISTEN; then
        echo "port $port is in use. Stop what runs there first."
        exit 1
    fi

# Check the UI: static checks, then browser checks if uicheck.json has a server and urls
audit: port-free
    #!/usr/bin/env bash
    set -euo pipefail
    rc=0
    nix run {{uicheck}}#static -- . || rc=1
    if [ -f uicheck.json ] && grep -q '"urls"' uicheck.json && grep -q '"server"' uicheck.json; then
        nix run {{uicheck}}#audit -- uicheck.json || rc=1
    fi
    exit $rc

# Shoot every screen into shots/: one PNG per state and a contact sheet per viewport
shots: port-free
    nix run {{uicheck}}#shots -- uicheck.json

# Land a branch on master: rebase, every check, ff-merge, then clean up and close the issue
land branch issue="":
    #!/usr/bin/env bash
    set -euo pipefail
    test "$(git branch --show-current)" = master || { echo "run from master"; exit 1; }
    test -z "$(git status --porcelain)" || { echo "master has changes"; exit 1; }
    wt=$(git worktree list --porcelain | awk -v b="branch refs/heads/{{branch}}" '/^worktree /{w=substr($0,10)} $0==b{print w}')
    if [ -n "$wt" ]; then
        git -C "$wt" rebase master || { git -C "$wt" rebase --abort; echo "rebase failed; aborted"; exit 1; }
        dir=$wt
    else
        # Whatever fails from here on, leave no half-done rebase and end on master.
        trap 'git rebase --abort 2>/dev/null || true; git checkout -q master' ERR
        git checkout -q {{branch}}
        git rebase master
        dir=.
    fi
    (
        cd "$dir"
        nix fmt
        git diff --exit-code
        test -z "$(git ls-files --others --exclude-standard)" || { echo "nix fmt left untracked files"; exit 1; }
        nix flake check
        nix develop -c just check
        just audit
    )
    trap - ERR
    git checkout -q master
    git merge --ff-only {{branch}}
    if [ -n "$wt" ]; then
        test -z "$(git -C "$wt" status --porcelain)" || { echo "merged; $wt has changes, left in place"; exit 1; }
        git worktree remove "$wt"
    fi
    git branch -d {{branch}}
    if [ -n "{{issue}}" ]; then gh issue close {{issue}}; fi

# Build and restart the banki container from the owner's dotfiles (master only)
deploy:
    #!/usr/bin/env bash
    set -euo pipefail
    test "$(git branch --show-current)" = master || { echo "deploy from master"; exit 1; }
    test -z "$(git status --porcelain)" || { echo "master has changes"; exit 1; }
    cd "${APPS_DIR:-$HOME/dotfiles/config/apps}"
    APPS_DIR=$PWD COMPOSE_FILE=$PWD/compose.yaml docker compose up -d --build --wait banki
