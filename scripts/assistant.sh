#!/usr/bin/env bash
# assistant.sh
# Answer the requests to the writing assistant and save the answers. Run from
# the folder with the posts. Without a request it does nothing.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
requests="$(node "$here/bin/blygoth.js" requests)"
if [ -z "$requests" ]; then
  echo "No requests to the assistant"
  exit 0
fi

if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && ! command -v claude >/dev/null; then
  # Installing needs no key, so it gets none.
  place="${RUNNER_TEMP:-$(mktemp -d)}/claude-code"
  env -u CLAUDE_CODE_OAUTH_TOKEN npm install --prefix "$place" --no-fund --no-audit --loglevel=error @anthropic-ai/claude-code@2
  export PATH="$place/node_modules/.bin:$PATH"
fi

result=0
node "$here/bin/blygoth.js" assist || result=$?
# The record and the post belong together, so they are saved together.
if ! bash "$here/scripts/save.sh" . posts "Answer a request to the assistant" assistant; then
  # The author saved the same lines in the meantime: their version stays, and
  # what is published next must not be a half-merged file.
  git rebase --abort 2>/dev/null || true
  git fetch --quiet
  git reset --quiet --hard "@{upstream}"
  echo "::error::The post was changed while the assistant was writing, so nothing was saved. The next push starts it again."
  exit 1
fi
exit "$result"
