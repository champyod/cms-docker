#!/usr/bin/env bash
# The `db` class's answers: what the shell script printed for a shape, replayed against the Rust `cms-db`.
# A capture is taken from the script itself — never through `./cms`, whose shim now execs the binary under
# test — and a row is green only when stdout, stderr and the exit code are equal.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly CASES="$HERE/db-class-cases.tsv"
readonly CAPTURES="$HERE/db-class"
readonly DB_BIN="${CMS_DB_BIN:-$ROOT/backend/target/debug/cms-db}"
readonly MIGRATE_SCRIPT="$ROOT/scripts/__db_migrate.sh"

fail() {
  echo "db-class: $1" >&2
  exit 2
}

workdir=""
cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
}
trap cleanup EXIT

rows() {
  local leaf="${1:-}"
  awk -F'\t' -v leaf="$leaf" 'NR > 1 && (leaf == "" || $1 == leaf) { print $2 "\t" $3 }' "$CASES"
}

capture_leaf() {
  local leaf="$1" row args argv code
  while IFS=$'\t' read -r row args; do
    read -r -a argv <<<"$args"
    mkdir -p "$CAPTURES/$row"
    set +e
    ( cd "$ROOT" && bash "$MIGRATE_SCRIPT" "${argv[@]}" ) >"$CAPTURES/$row/stdout" 2>"$CAPTURES/$row/stderr"
    code=$?
    set -e
    printf '%s\n' "$code" >"$CAPTURES/$row/exit"
    printf 'db-class: captured %s from the script (exit %s)\n' "$row" "$code"
  done < <(rows "$leaf")
}

check_row() {
  local row="$1" args="$2" argv code failed=0
  read -r -a argv <<<"$args"
  workdir="$(mktemp -d)"
  set +e
  ( cd "$ROOT" && CMS_REPO_ROOT="$ROOT" "$DB_BIN" migrate "${argv[@]}" >"$workdir/stdout" 2>"$workdir/stderr" )
  code=$?
  set -e
  if ! cmp -s "$CAPTURES/$row/stdout" "$workdir/stdout"; then
    echo "DIFF $row: stdout differs"
    diff -u "$CAPTURES/$row/stdout" "$workdir/stdout" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$CAPTURES/$row/stderr" "$workdir/stderr"; then
    echo "DIFF $row: stderr differs"
    diff -u "$CAPTURES/$row/stderr" "$workdir/stderr" | head -20 || true
    failed=1
  fi
  if [[ "$code" != "$(cat "$CAPTURES/$row/exit")" ]]; then
    echo "DIFF $row: exit $code, captured $(cat "$CAPTURES/$row/exit")"
    failed=1
  fi
  rm -rf "$workdir"
  workdir=""
  [[ "$failed" -eq 0 ]] && printf 'db-class: %s equal\n' "$row"
  return "$failed"
}

check_leaf() {
  local leaf="$1" row args total=0 failed=0
  [[ -x "$DB_BIN" ]] || fail "not built: $DB_BIN"
  while IFS=$'\t' read -r row args; do
    total=$((total + 1))
    check_row "$row" "$args" || failed=1
  done < <(rows "$leaf")
  [[ "$total" -gt 0 ]] || fail "no rows for leaf $leaf"
  [[ "$failed" -eq 0 ]] && printf 'db-class: %s row(s) equal\n' "$total"
  return "$failed"
}

main() {
  local mode="${1:-}" leaf=""
  shift || true
  if [[ "${1:-}" == "--leaf" ]]; then
    leaf="${2:-}"
    shift 2 || true
  fi
  case "$mode" in
    capture) capture_leaf "$leaf" ;;
    check) check_leaf "$leaf" ;;
    *) fail "usage: db-class.sh capture|check [--leaf <id>]" ;;
  esac
}

main "$@"
