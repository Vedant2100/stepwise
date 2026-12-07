#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for t in test_*.py; do
  echo "== $t"
  python3 "$t"
done
echo "All browser tests passed."
