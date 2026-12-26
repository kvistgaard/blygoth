#!/usr/bin/env bash
# Commit what a check changed in data/. Someone may have saved a draft in the
# meantime, so a refused push is tried again on top of the newer state.
set -euo pipefail

[ -d data ] || exit 0
git add data
if git diff --cached --quiet; then
  echo "Nothing new"
  exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit --quiet -m "Regular check"
for attempt in 1 2 3; do
  if git push --quiet; then exit 0; fi
  sleep "$attempt"
  git pull --quiet --rebase
done
git push --quiet
