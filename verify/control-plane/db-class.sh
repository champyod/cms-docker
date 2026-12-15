#!/usr/bin/env bash
# The `db` class's answers: what the shell printed for a shape, replayed against the Rust `cms-db`.
# A capture is taken from the script itself — never through `./cms`, whose shim now execs the binary under
# test — and a row is green only when stdout, stderr and the exit code are equal. A row whose `env` is
# `no-env` runs in a throwaway tree, so the answer cannot depend on whether this checkout carries a `.env`.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly CASES="$HERE/db-class-cases.tsv"
readonly CAPTURES="$HERE/db-class"
readonly DB_BIN="${CMS_DB_BIN:-$ROOT/backend/target/debug/cms-db}"

fail() {
  echo "db-class: $1" >&2
  exit 2
}

workdir=""
tree=""
cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
  [[ -z "$tree" ]] || rm -rf "$tree"
}
trap cleanup EXIT

rows() {
  local leaf="${1:-}"
  awk -F'\t' -v leaf="$leaf" 'NR > 1 && (leaf == "" || $1 == leaf) { print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 }' "$CASES"
}

# A throwaway tree with the scripts copied in, but never a `.env`.
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib"
  cp "$ROOT/scripts/__apply_sql.sh" "$ROOT/scripts/__cms-db-init.sh" "$ROOT/scripts/__db_migrate.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

capture_leaf() {
  local leaf="$1" row verb env ref argv code where
  while IFS=$'\t' read -r row verb env ref _; do
    read -r -a argv <<<"$ref"
    mkdir -p "$CAPTURES/$row"
    if [[ "$env" == "no-env" ]]; then
      make_tree
      where="$tree"
    else
      where="$ROOT"
    fi
    set +e
    ( cd "$where" && bash "$where/${argv[0]}" "${argv[@]:1}" ) >"$CAPTURES/$row/stdout" 2>"$CAPTURES/$row/stderr"
    code=$?
    set -e
    [[ -z "$tree" ]] || rm -rf "$tree"
    tree=""
    printf '%s\n' "$code" >"$CAPTURES/$row/exit"
    printf 'db-class: captured %s from the script (exit %s)\n' "$row" "$code"
  done < <(rows "$leaf")
}

check_row() {
  local row="$1" verb="$2" env="$3" args="$4" argv code failed=0 where
  read -r -a argv <<<"$args"
  workdir="$(mktemp -d)"
  if [[ "$env" == "no-env" ]]; then
    tree="$(mktemp -d)"
    where="$tree"
  else
    where="$ROOT"
  fi
  set +e
  ( cd "$where" && CMS_REPO_ROOT="$where" "$DB_BIN" "$verb" "${argv[@]}" >"$workdir/stdout" 2>"$workdir/stderr" )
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
  [[ -z "$tree" ]] || rm -rf "$tree"
  workdir=""
  tree=""
  [[ "$failed" -eq 0 ]] && printf 'db-class: %s equal\n' "$row"
  return "$failed"
}

check_leaf() {
  local leaf="$1" row verb env ref args total=0 failed=0
  [[ -x "$DB_BIN" ]] || fail "not built: $DB_BIN"
  while IFS=$'\t' read -r row verb env ref args; do
    total=$((total + 1))
    check_row "$row" "$verb" "$env" "$args" || failed=1
  done < <(rows "$leaf")
  [[ "$total" -gt 0 ]] || fail "no rows in $CASES"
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
