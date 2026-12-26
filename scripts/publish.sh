#!/usr/bin/env bash
# publish.sh <website repository folder> <blyg folder in it>
# Publish, wait until the site shows it, send the copies, then publish the
# addresses of the copies. Run from the folder with the posts.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
export BLYG_FOLDER="$1/$2"
result=0

publish() {
  local code=0
  node "$here/bin/blygoth.js" publish || code=$?
  # 3: some posts have a mistake in them; the others are published all the same.
  if [ "$code" -ne 0 ] && [ "$code" -ne 3 ]; then exit "$code"; fi
  result=$code
  bash "$here/scripts/save.sh" "$1" "$2" "Update the blyg"
}

publish "$@"
# Whatever was sent must be saved, or it could be sent twice.
shared=0
node "$here/bin/blygoth.js" share || shared=$?
bash "$here/scripts/save.sh" . data "Record what was sent"
publish "$@"
if [ "$shared" -ne 0 ]; then exit "$shared"; fi
# The regular check would report the same mistake every 15 minutes.
if [ "${REPORT_MISTAKES:-yes}" = yes ]; then exit "$result"; fi
