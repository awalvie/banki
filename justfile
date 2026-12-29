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

# Like `deps`, for the Android app
[private]
mobile-deps:
    cd mobile && if [ ! node_modules/.package-lock.json -nt package-lock.json ]; then npm ci; fi

# Type-check, test and build the web app, and type-check and test the server and the Android app, side by side
check: deps mobile-deps
    #!/usr/bin/env bash
    set -uo pipefail
    (cd app && npx tsc --noEmit) & types=$!
    (cd app && npm test) & tests=$!
    (cd app && npm run build) & build=$!
    (cd mobile && npm run typecheck) & mobile_types=$!
    (cd mobile && npm test) & mobile_tests=$!
    node --test app/tests/checks.test.mjs & own=$!
    just check-server & server=$!
    rc=0
    for p in $types $tests $build $mobile_types $mobile_tests $own $server; do wait $p || rc=1; done
    exit $rc

# Check only what your change can break (compared with master). Use it while you work. `--ui` adds the browser checks.
quick *flags:
    nix develop -c node app/tests/checks.mjs quick {{flags}}

# Every check. A check that passed on the same files does not run again. `just full --force` runs all.
full *flags:
    nix develop -c node app/tests/checks.mjs full {{flags}}

# Type-check and test the Android app only
check-mobile: mobile-deps
    cd mobile && npm run typecheck && npm test

# Type-check and test the server only
check-server: deps
    app/node_modules/.bin/tsc -p server/tsconfig.json
    node --disable-warning=ExperimentalWarning --test "server/*.test.ts"

# Build a debug APK into mobile/android/app/build/outputs/apk/debug. No Expo account, no cloud.
android:
    nix develop .#android -c bash -c 'cd mobile && npm ci && npx expo prebuild --platform android --no-install && cd android && ./gradlew assembleDebug'

# Build a release APK with the JS inside (signed with the debug key, only for tests). `abis` is for example x86_64 for an emulator.
# Kotlin compiles in the Gradle process, so that process gets more room than the template gives it.
android-release abis="armeabi-v7a,arm64-v8a,x86,x86_64":
    nix develop .#android -c bash -c 'cd mobile && npm ci && node scripts/gen-licences.mjs && npx expo prebuild --platform android --no-install && cd android && ./gradlew --no-daemon -Pkotlin.compiler.execution.strategy=in-process "-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g" assembleRelease -PreactNativeArchitectures={{abis}}'

# Drive the release APK on a headless emulator: files in and out, and every screen in light and dark into shots/android/.
# Build the APK first: `just android-release x86_64`. The recipe stops its own emulator.
android-test: deps
    nix develop .#android -c node mobile/scripts/android-test.mjs

# Install, offline use and updates, in a real browser. Builds into a temp folder.
offline: deps
    cd app && node tests/offline.mjs

# Two real tabs, storage, the security policy and file://, in a real browser. Builds into a temp folder.
tabs: deps
    cd app && node tests/tabs.mjs

# The keyboard paths, with the keyboard only, and read aloud, in a real browser. Builds into a temp folder.
keys: deps
    cd app && node tests/keys.mjs

# Sync and logins: a computer and a phone on a real server, in a real browser. Builds into a temp folder.
sync: deps
    cd app && node tests/sync.mjs

# Make the PNG icons in app/public from the mark
icons:
    #!/usr/bin/env bash
    set -euo pipefail
    tmp=$(mktemp -d)
    # Full bleed: no round corners (the phone cuts its own shape), the cabin moved into the safe circle.
    sed -e 's/ rx="28"//' -e 's|<path d="M30 104V90|<g transform="translate(10 -4)"><path d="M30 104V90|' -e 's|rx="1" fill="#fbf3e4"/>|&</g>|' docs/banki-mark.svg > "$tmp/full.svg"
    for spec in "docs/banki-mark.svg 192 icon-192" "docs/banki-mark.svg 512 icon-512" "$tmp/full.svg 512 icon-maskable-512" "$tmp/full.svg 180 apple-touch-icon"; do
        read -r src size name <<<"$spec"
        nix shell nixpkgs#librsvg -c rsvg-convert -w "$size" -h "$size" "$src" -o "app/public/$name.png"
    done
    rm -r "$tmp"

# Rebuild the .apkg test fixtures with real Anki (needs nix). Names rebuild only those: `just fixtures hard`
fixtures *names:
    #!/usr/bin/env bash
    set -euo pipefail
    lib=$(nix build 'nixpkgs#anki^lib' --no-link --print-out-paths)
    ft=$(nix build 'nixpkgs#libfaketime^out' --no-link --print-out-paths)
    PYTHONPATH=$(echo "$lib"/lib/python3*/site-packages) \
    FAKETIME_LIB="$ft/lib/libfaketime.so.1" \
    nix shell nixpkgs#python3 -c python3 app/tests/fixtures/build_apkg_fixtures.py {{names}}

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

# Check the UI: static checks, then the browser checks. `--quick`: phone and desktop, light, default mode only. `--only sync,list`: only these parts
audit *flags:
    #!/usr/bin/env bash
    set -uo pipefail
    nix run {{uicheck}}#static -- . & static=$!
    rc=0
    nix develop -c node app/tests/ui.mjs audit {{uicheck}} {{flags}} || rc=1
    wait $static || rc=1
    exit $rc

# Shoot every screen into shots/: one PNG per state and a contact sheet per viewport. `just shots --dark` for dark.
shots *flags:
    nix develop -c node app/tests/ui.mjs shots {{uicheck}} {{flags}}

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
        # Each check, but not one that passed on these files before.
        just full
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
