#!/usr/bin/env bash
# wait.sh <seconds>
# Waits for the next scheduled post and then starts Publish. A machine on GitHub
# may not run for long, so after the given time it starts the next one and ends.
# The posts are read again every minute, because a time can be changed. Run from
# the repository with the posts, which is set to what is on GitHub.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
last=$((SECONDS + $1))

start() {
  gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/$1.yml/dispatches" -f ref=main
}

while true; do
  # Without a connection, go on with the posts as they were.
  if git fetch --quiet --depth 1 origin main; then git reset --quiet --hard FETCH_HEAD; fi
  left="$(node "$here/bin/blygoth.js" next)"
  if [ -z "$left" ]; then echo "No post is due soon"; exit 0; fi
  if [ "$left" -eq 0 ]; then echo "A post is due"; start publish; exit 0; fi
  if [ "$SECONDS" -ge "$last" ]; then echo "The next post is due in $left seconds"; start wait; exit 0; fi
  sleep $((left < 60 ? left : 60))
done
