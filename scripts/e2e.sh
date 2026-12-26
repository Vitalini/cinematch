#!/usr/bin/env bash
# End-to-end check: a fresh fixture catalog in data/pglite-e2e, a production build in .next-e2e
# (so a server running from .next keeps working), and the Playwright specs against `next start`
# on PW_PORT (default 4317, never 3000) and PW_PORT + 1 (token mode, with film images on).
#   bash scripts/e2e.sh [playwright args]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
bin="node_modules/.bin"
export PW_PORT="${PW_PORT:-4317}"
export NEXT_DIST_DIR=".next-e2e"
# The specs prove the zero-key mode: no optional key reaches the server.
unset E2E_SWITCHED_OFF TMDB_API_TOKEN TMDB_DISPLAY FILM_IMAGES ANTHROPIC_API_KEY LLM_ENABLED ADMIN_TOKEN ADMIN_LOCAL BACKUP_DIR ADMIN_TEST_JOBS CINEMATCH_HTTP_FIXTURES CINEMATCH_TODAY

# The pictures of the README need one server, no film images and the same day each time.
servers=(data/pglite-e2e data/pglite-e2e-token)
if [[ " $* " == *" readme "* ]]; then
  servers=(data/pglite-e2e)
  export CINEMATCH_TODAY=2026-12-26
fi

for port in "$PW_PORT" "$((PW_PORT + 1))"; do
  if ! node -e 'require("net").createServer().once("error", () => process.exit(1)).listen(+process.argv[1], () => process.exit(0))' "$port"; then
    echo "e2e: port $port is already in use. Stop that server or set PW_PORT to a free pair of ports." >&2
    exit 2
  fi
done

# Film images need the logo file: a drawn stand-in, when this copy has none.
if [[ ${#servers[@]} == 2 && ! -e public/tmdb-logo.svg ]]; then
  trap 'rm -f public/tmdb-logo.svg' EXIT
  cp e2e/fixtures/tmdb-logo-stand-in.svg public/tmdb-logo.svg
fi

fresh_data() {
  for dir in "${servers[@]}"; do
    rm -rf "$dir" "$dir-backups" "$dir".pre-restore-*
    "$bin/tsx" src/db/fixture-catalog.ts --dir "$dir" $([[ "$dir" == *-token ]] && echo --film-images)
  done
}
fresh_data
"$bin/next" build
"$bin/playwright" test --reporter=line "$@"

# The same two servers again, with one TMDB switch off beside the token: its screens are those without a token.
if [[ $# == 0 || "$*" == *film-images* ]]; then
  for switch in TMDB_DISPLAY FILM_IMAGES; do
    fresh_data
    E2E_SWITCHED_OFF="$switch" "$bin/playwright" test --reporter=line --pass-with-no-tests "$@"
  done
fi
