#!/usr/bin/env bash
# With no usable comparison (nightly, manual or rewritten history), run everything.
set -euo pipefail
if [[ $# == 2 ]] && git diff --quiet "$1" "$2" -- \
    'src/components/Earth*' 'src/components/earth*' 'src/styles/world.css' \
    'src/lib/earth*' 'src/lib/islands*' 'src/lib/terrain*' 'src/lib/webgl*' \
    'src/lib/embed*' 'src/lib/semantic*' 'src/lib/fixtures/world*' \
    'e2e/*earth*' e2e/test_island_dive.py e2e/_env.py e2e/run.sh e2e/suites.sh \
    .github/workflows/browser-tests.yml package.json package-lock.json \
    && git diff --quiet -G '[Ee]arth|[Ii]sland|[Ww]orld|[Ww]eb[Gg][Ll]' "$1" "$2" -- src; then
  echo '["first","second"]'
else
  echo '["first","second","world"]'
fi
