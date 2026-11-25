#!/usr/bin/env bash
# End-to-end check: a fresh fixture catalog in data/pglite-e2e, a production build in .next-e2e
# (so a server running from .next keeps working), and the Playwright specs against `next start`
# on PW_PORT (default 4317, never 3000).
#   bash scripts/e2e.sh [playwright args]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
bin="node_modules/.bin"
export PW_PORT="${PW_PORT:-4317}"
export NEXT_DIST_DIR=".next-e2e"
# The specs prove the zero-key mode: no optional key reaches the server.
unset TMDB_API_TOKEN ANTHROPIC_API_KEY LLM_ENABLED

if ! node -e 'require("net").createServer().once("error", () => process.exit(1)).listen(+process.argv[1], () => process.exit(0))' "$PW_PORT"; then
  echo "e2e: port $PW_PORT is already in use. Stop that server or set PW_PORT to a free port." >&2
  exit 2
fi

rm -rf data/pglite-e2e
"$bin/tsx" src/db/fixture-catalog.ts --dir data/pglite-e2e
"$bin/next" build
"$bin/playwright" test --reporter=line "$@"
