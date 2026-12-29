#!/usr/bin/env bash
# publish.sh <website repository folder> <blyg folder in it>
# Publish, wait until the site shows it, send the copies, then publish the
# addresses of the copies. Run from the folder with the posts.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
result=0

# Publishing is switched off: say what would happen, and keep nothing.
if [ "${BLYG_TRIAL:-no}" = yes ]; then
  BLYG_FOLDER="$(mktemp -d)"
  export BLYG_FOLDER
  exec node "$here/bin/blygoth.js" publish
fi
export BLYG_FOLDER="$1/$2"

publish() {
  local code=0
  node "$here/bin/blygoth.js" publish || code=$?
  # 3: some posts have a mistake in them; the others are published all the same.
  if [ "$code" -ne 0 ] && [ "$code" -ne 3 ]; then exit "$code"; fi
  result=$code
  # First the ids of new posts: without them a post could be published twice.
  bash "$here/scripts/save.sh" . posts "Record new ids, names and pins"
  bash "$here/scripts/save.sh" . templates "Update the templates for notes in threads"
  bash "$here/scripts/save.sh" . hoppers "Record new hoppers and their addresses"
  bash "$here/scripts/save.sh" "$1" "$2" "Update the blyg"
}

publish "$@"
# Whatever was sent must be saved, or it could be sent twice.
shared=0
node "$here/bin/blygoth.js" share || shared=$?
bash "$here/scripts/save.sh" . data "Record what was published and sent"
BLYG_REPORT=no publish "$@"
if [ "$shared" -ne 0 ]; then exit "$shared"; fi
# The regular check would report the same mistake every 15 minutes.
if [ "${REPORT_MISTAKES:-yes}" = yes ]; then exit "$result"; fi
