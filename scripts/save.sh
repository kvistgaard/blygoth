#!/usr/bin/env bash
# save.sh <repository folder> <path in it> <message>
# Commit and push what changed there. Someone may have saved something else in
# the meantime, so a refused push is tried again on top of the newer state.
set -euo pipefail

cd "$1"
[ -e "$2" ] || exit 0
git add -- "$2"
if git diff --cached --quiet; then
  echo "Nothing new in $2"
  exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit --quiet -m "$3"
for attempt in 1 2 3; do
  if git push --quiet; then exit 0; fi
  sleep "$attempt"
  # Other files of this run are saved later; without autostash they stop the pull.
  git pull --quiet --rebase --autostash
done
git push --quiet
