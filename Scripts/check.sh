#!/bin/bash
# Local acceptance tests. Do not touch the installed application or the primary ledger.
set -euo pipefail
cd "$(dirname "$0")/.."
unset XIAOMAN_DATA_DIR XIAOMAN_UI_TEST
for f in Scripts/*.sh; do bash -n "$f"; done
for f in Web/*.js; do node --check "$f"; done
swift test
node --test Tests/*.mjs
Scripts/build.sh
bundle="$PWD/dist/Grain.app"
codesign --verify --deep --strict "$bundle"
cli="$bundle/Contents/MacOS/xiaoman-cli"
Scripts/test-agent.sh "$cli"
python3 Tests/assets.py "$cli"
Scripts/test-window.sh
printf 'PASS · Grain acceptance checks complete\n'
