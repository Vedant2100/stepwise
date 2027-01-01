#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
LC_COLLATE=C
suite=${1:-all}
case "$suite" in
  all|first|second|world) ;;
  *) echo "Usage: $0 [all|first|second|world]" >&2; exit 2 ;;
esac

for t in test_*.py; do
  # Split near the midpoint of measured CI time. New files join automatically.
  if [[ "$t" == test_earth.py || "$t" == test_island_dive.py ]]; then
    group=world
  elif [[ "$t" < test_link_intake.py ]]; then
    group=first
  else
    group=second
  fi
  if [[ "$suite" == all || "$suite" == "$group" ]]; then
    echo "== $t"
    python3 "$t"
  fi
done
echo "Browser tests passed ($suite)."
