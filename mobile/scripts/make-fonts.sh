#!/usr/bin/env bash
# Phones need TTF, and @fontsource ships WOFF. Convert the weights the app uses into assets/fonts. Run: bash mobile/scripts/make-fonts.sh
set -euo pipefail
cd "$(dirname "$0")/.."
out=assets/fonts
mkdir -p "$out"
nix shell nixpkgs#python3Packages.fonttools nixpkgs#python3 -c env PYTHONPATH="$(nix build nixpkgs#python3Packages.fonttools --no-link --print-out-paths)/lib/$(ls $(nix build nixpkgs#python3Packages.fonttools --no-link --print-out-paths)/lib)/site-packages" python3 - <<'PY'
from fontTools.ttLib import TTFont
src = "node_modules/@fontsource"
for fam, name, weights in [("gabarito", "Gabarito", (400, 600, 700, 800)), ("onest", "Onest", (400, 500, 600))]:
    for w in weights:
        f = TTFont(f"{src}/{fam}/files/{fam}-latin-{w}-normal.woff")
        f.flavor = None
        f.save(f"assets/fonts/{name}-{w}.ttf")
PY
