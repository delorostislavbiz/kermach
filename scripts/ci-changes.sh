#!/usr/bin/env bash
# The file filter of the CI job `changes` (.github/workflows/ci.yml), kept here so it can be tried on a list by hand:
#   bash scripts/ci-changes.sh names.txt      (one changed file per line; a renamed file with its old name too)
# Prints two lines, code=true|false and daemon=true|false.
#   code=false   every file is under docs/ or a *.md at the root: nothing to check.
#   daemon=false every other file is under a folder only the app reads (MAIN_ONLY): the daemon's own suites can be skipped.
# The list is of folders known to be outside the daemon, its build and its tests, so a new folder runs everything.
set -euo pipefail
MAIN_ONLY='^(main|renderer|plugins|icons|fonts)/'
names=$(grep -v '^$' "$1" || true)
other=$(printf '%s\n' "$names" | grep -Ev '^docs/|^[^/]+\.md$' | grep -v '^$' || true)
if [ -z "$other" ]; then
  echo "code=false"
  echo "daemon=false"
  exit 0
fi
echo "code=true"
if printf '%s\n' "$other" | grep -Evq "$MAIN_ONLY"; then echo "daemon=true"; else echo "daemon=false"; fi
