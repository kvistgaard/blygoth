#!/usr/bin/env bash
# write.sh <website repository folder> <blyg folder in it, or nothing>
# Turn what was written on GitHub into posts, publish them, and answer there.
# Without a blyg folder the posts are only saved.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"

node "$here/bin/blygoth.js" collect
bash "$here/scripts/save.sh" . . "Write posts"
if [ -n "$2" ]; then
  # After a failure nobody knows what is online; the next run answers.
  bash "$here/scripts/publish.sh" "$1" "$2"
  export BLYG_FOLDER="$1/$2"
fi
node "$here/bin/blygoth.js" answer
bash "$here/scripts/save.sh" . data "Record the answers"
