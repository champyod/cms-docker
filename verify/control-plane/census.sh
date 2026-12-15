#!/usr/bin/env bash
# R.7.1 control plane census: one row per entry under scripts, with the callers that reach it and the
# destination it must end at. A row that callers still reach cannot be marked deleted, so the census
# and the deletion ledger cannot drift apart silently.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/census.tsv"
readonly TUI="$ROOT/tools/cms-tui/src"

fail() {
  echo "census: $1" >&2
  exit 2
}

entries() {
  find "$ROOT/scripts" -maxdepth 1 -name '__*.sh' -print
  find "$ROOT/scripts" -mindepth 2 -name '*.sh' -print
}

matches() {
  local count
  count="$(grep -c -- "$1" 2>/dev/null || true)"
  [[ "${count:-0}" -gt 0 ]]
}

callers_of() {
  local base=$1 self=$2
  local found=""
  if sed -n '/^[[:space:]]*#/d; p' "$ROOT/cms" | matches "$base"; then
    found+="cms,"
  fi
  # A Rust binary calling a script is a caller too: without this the census calls a script that only the
  # Rust CLI runs unreachable, and the retire gate would delete a live one.
  if [[ -d "$ROOT/backend/crates" ]] &&
    grep -rq --exclude-dir=target -- "$base" "$ROOT/backend/crates" 2>/dev/null; then
    found+="backend,"
  fi
  if [[ -d "$TUI" ]] && grep -rq -- "$base" "$TUI"; then
    found+="tui,"
  fi
  # A comment naming a script is not a caller: strip comment lines before counting, or a retired name in a
  # stale comment keeps a deleted script looking reachable forever.
  if find "$ROOT/scripts" -type f -name '*.sh' ! -name "$(basename "$self")" -print0 2>/dev/null |
    xargs -0 -r sed -n '/^[[:space:]]*#/d; p' | matches "$base"; then
    found+="scripts,"
  fi
  if [[ -f "$ROOT/Makefile" ]] && grep -q -- "$base" "$ROOT/Makefile"; then
    found+="makefile,"
  fi
  if grep -rq --exclude-dir=node_modules --exclude-dir=.next -- "$base" "$ROOT/admin-panel" 2>/dev/null; then
    found+="panel,"
  fi
  if grep -rq --include='*.md' -- "$base" "$ROOT" 2>/dev/null; then
    found+="docs,"
  fi
  if [[ -d "$ROOT/tests" ]] && grep -rq -- "$base" "$ROOT/tests" 2>/dev/null; then
    found+="tests,"
  fi
  local compose workflow
  for compose in "$ROOT"/docker-compose*.yml; do
    [[ -f "$compose" ]] || continue
    if grep -q -- "$base" "$compose"; then
      found+="$(basename "$compose"),"
    fi
  done
  for workflow in "$ROOT"/.github/workflows/*.yml; do
    [[ -f "$workflow" ]] || continue
    if grep -q -- "$base" "$workflow"; then
      found+="workflows/$(basename "$workflow"),"
    fi
  done
  printf '%s' "${found%,}"
}

# A script still reached by compose or CI must become Rust (DoM-1 forbids it there); one reached only
# by the CLI or the TUI becomes a Rust verb; one nothing reaches is deleted with this grep as proof.
destination_of() {
  local callers=$1
  if [[ -z "$callers" ]]; then
    printf 'deleted-with-proof'
    return
  fi
  if [[ "$callers" == *docker-compose* || "$callers" == *workflows* ]]; then
    printf 'rust-service'
    return
  fi
  printf 'rust-cli'
}
collect() {
  local path
  local rows=0
  printf 'path\tlines\tcallers\tdestination\n'
  while IFS= read -r path; do
    local relative base lines callers destination
    relative="${path#"$ROOT"/}"
    base="$(basename "$path")"
    lines="$(wc -l <"$path" | tr -d ' ')"
    callers="$(callers_of "$base" "$path")"
    destination="$(destination_of "$callers")"
    printf '%s\t%s\t%s\t%s\n' "$relative" "$lines" "${callers:--}" "$destination"
    rows=$((rows + 1))
  done < <(entries | sort)
  printf 'ROWS\t%s\n' "$rows" >&2
}

main() {
  local generated
  generated="$(mktemp)"
  local rows
  rows="$( { collect >"$generated"; } 2>&1 >/dev/null | sed -n 's/^ROWS\t//p' )"
  if [[ "${1:-}" == "--check" ]]; then
    if ! diff -u "$OUT" "$generated" >/dev/null; then
      echo "census: $OUT is stale; regenerate it" >&2
      diff -u "$OUT" "$generated" >&2 || true
      rm -f "$generated"
      exit 2
    fi
    echo "census: $OUT matches the tree ($rows rows)"
    rm -f "$generated"
    return
  fi
  mv "$generated" "$OUT"
  printf 'census: %s rows in %s\n' "$rows" "$OUT"
  for destination in rust-cli rust-service deleted-with-proof; do
    printf '  %-19s %s\n' "$destination" "$(awk -F'\t' -v d="$destination" '$4 == d' "$OUT" | wc -l | tr -d ' ')"
  done
}

main "$@"
