#!/usr/bin/env bash
# Quiet gate: runs each step with its output in .gate-logs/<step>.log.
# Prints PASS, or one "FAIL: <step> (<log>)" line per failed step. Needs no network and no catalog.
# --full adds the evaluation gate on the local catalog (golden set; MovieLens when reachable) and
# the e2e specs on a fresh fixture catalog (scripts/e2e.sh, port PW_PORT, default 4317).
set -uo pipefail

full=0
[[ "${1:-}" == "--full" ]] && full=1

cd "$(git rev-parse --show-toplevel)" || exit 2
logs=".gate-logs"
mkdir -p "$logs"
bin="node_modules/.bin"

run_step() {
  local name="$1"; shift
  if ! "$@" >"$logs/$name.log" 2>&1; then
    echo "FAIL: $name ($logs/$name.log)"
    failed=1
  fi
}

secrets_history() {
  git log -p --all | "$bin/secretlint" --stdinFileName=history.patch
}

failed=0
run_step secrets "$bin/secretlint" "**/*"
run_step secrets-history secrets_history
run_step pii bash scripts/scan-pii.sh
run_step links "$bin/tsx" scripts/check-links.ts
run_step typecheck "$bin/tsc" --noEmit
run_step lint "$bin/eslint" .
run_step unit "$bin/vitest" run
((full)) && run_step eval "$bin/tsx" src/eval/gate.ts
((full)) && run_step e2e bash scripts/e2e.sh

if ((failed == 0)); then
  echo "PASS"
  exit 0
fi
exit 1
