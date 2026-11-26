#!/usr/bin/env bash
# Personal-data scan for tracked (default) or staged (--staged) files and commit metadata.
# Prints file:line for every hit and exits 1 when anything is found.
# Patterns: absolute home paths, email addresses, and the fixed strings listed in the
# untracked .pii-denylist (one per line). Lines matching a regex in .pii-allow are ignored.
set -uo pipefail

cd "$(git rev-parse --show-toplevel)" || exit 2

mode="tracked"
[[ "${1:-}" == "--staged" ]] && mode="staged"

home_re='(^|[^A-Za-z0-9_.-])/(Users|home)/[^/[:space:]]+'
email_re='[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'

denylist=""
if [[ -s .pii-denylist ]]; then
  denylist=".pii-denylist"
else
  echo "scan-pii: no .pii-denylist, checking paths and addresses only" >&2
fi

allow_filter() {
  if [[ -s .pii-allow ]]; then grep -vE -f <(grep -vE '^(#|$)' .pii-allow); else cat; fi
}

# Reads content on stdin and prints "<name>:<line>" for each hit.
scan_stream() {
  local name="$1" content
  content="$(cat)"
  # The allow list only excuses path and address hits; a denylisted name is always a hit.
  {
    grep -nIE -e "$home_re" -e "$email_re" <<<"$content" | allow_filter
    [[ -n "$denylist" ]] && grep -nIiF -f <(grep -v '^$' "$denylist") <<<"$content"
  } | cut -d: -f1 | sort -un | sed "s|^|$name:|"
}

hits=""
if [[ "$mode" == "staged" ]]; then
  while IFS= read -r -d '' f; do
    hits+="$(git show ":$f" 2>/dev/null | scan_stream "$f")"$'\n'
  done < <(git diff --cached --name-only -z --diff-filter=ACMR)
else
  while IFS= read -r -d '' f; do
    [[ -f "$f" ]] || continue
    hits+="$(scan_stream "$f" <"$f")"$'\n'
  done < <(git ls-files -z)
  hits+="$(git log --all --format='%an%n%ae%n%cn%n%ce%n%B' | scan_stream "commit-metadata")"$'\n'
fi

hits="$(grep -v '^$' <<<"$hits" || true)"
if [[ -n "$hits" ]]; then
  echo "$hits"
  exit 1
fi
exit 0
