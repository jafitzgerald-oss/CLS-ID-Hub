#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "=== 1. Building extension + bookmarklet ==="
python3 "${ROOT_DIR}/build.py"

echo "=== 2. Running v30 bookmarklet upgrade/rerun/teardown test ==="
cd "${ROOT_DIR}/tests"
OUT="$(gjs run30.js)"
echo "run30.js -> ${OUT}"
if [[ "${OUT}" != *"undefined 0"* ]]; then
  echo "ERROR: run30.js did not end with 'undefined 0'"
  exit 1
fi

echo "=== 3. Running all v30 unit test suites ==="
cd "${ROOT_DIR}/dist"
for t in \
  test_hotspots30.js \
  test_quiz30.js \
  test_panels30.js \
  test_misc30.js \
  test_table30.js \
  test_picker30.js \
  test_move30.js \
  test_extension_bridge.js; do
  echo "--- ${t} ---"
  gjs "../tests/${t}"
done

echo "--- test_v30.js ---"
gjs -c "globalThis.mdCodeAttr=null; imports.gi.versions.GLib='2.0'; eval(new TextDecoder().decode(imports.gi.GLib.file_get_contents('../tests/test_v30.js')[1]));"

echo "ALL TESTS PASSED."
