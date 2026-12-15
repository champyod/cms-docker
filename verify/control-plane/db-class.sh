#!/usr/bin/env bash
# The `db` class's answers: what the shell printed for a shape, replayed against the Rust `cms-db`.
# A capture is taken from the script itself — never through `./cms`, whose shim now execs the binary under
# test — and a row is green only when stdout, stderr and the exit code are equal. A row whose `env` is
# `no-env` or `stub-*` runs in a throwaway tree, so the answer cannot depend on whether this checkout
# carries a `.env`; the stub tree also carries `.env`, `config.toml` and a stub `docker` on PATH.
# The `db migrate` rows are check-only: their reference text used to come from the deleted migrate
# script, so `ref` now names the verb, `capture` is not a way to re-record them, and the existing
# captures under `db-class/` are the approved baseline.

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
STUB_RUNNING=true
STUB_PSQL=1
STUB_LOG=""
STUB_CONFIRM=no
STUB_FAIL_TARGET=""
cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
  [[ -z "$tree" ]] || rm -rf "$tree"
}
trap cleanup EXIT

rows() {
  local leaf="${1:-}"
  awk -F'\t' -v leaf="$leaf" 'NR > 1 && (leaf == "" || $1 == leaf) { print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 }' "$CASES"
}

# A throwaway tree with the scripts that still exist copied in, but never a `.env`. The two db
# scripts this class used to capture from are gone; `db migrate` runs its make steps in Rust now, so
# the migrate rows are answered by the binary alone and `capture` cannot re-record them.
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib"
  cp "$ROOT/scripts/__apply_sql.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

# The scenario picks which precondition the script should see failing.
make_sandbox() {
  local scenario="$1"
  make_tree
  printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=secret\nPOSTGRES_DB=cmsdb\nPOSTGRES_PORT=5432\n' >"$tree/.env"
  printf '[core]\nACTIVE_DATABASE = "default"\n\n[db_default]\nPOSTGRES_DB = "cmsdb"\n' >"$tree/config.toml"
  mkdir -p "$tree/bin"
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  inspect)
    if [[ "${2:-}" == "-f" ]]; then printf '%s\n' "${STUB_RUNNING:-false}"; fi
    exit 0
    ;;
  exec)
    printf '%s' "${STUB_PSQL-1}"
    exit 0
    ;;
esac
exit 0
STUB
  chmod +x "$tree/bin/docker"
  cat >"$tree/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${STUB_LOG:-/dev/null}"
if [[ "${1:-}" == "${STUB_FAIL_TARGET:-}" ]]; then exit 1; fi
exit 0
STUB
  chmod +x "$tree/bin/make"
  STUB_RUNNING=true
  STUB_PSQL=1
  STUB_LOG=""
  STUB_CONFIRM=no
  STUB_FAIL_TARGET=""
  case "$scenario" in
    stopped) STUB_RUNNING=false ;;
    profile-missing) printf '[core]\nACTIVE_DATABASE = "ghost"\n' >"$tree/config.toml" ;;
    profile-no-db) printf '[core]\nACTIVE_DATABASE = "default"\n\n[db_default]\nPOSTGRES_USER = "cmsuser"\n' >"$tree/config.toml" ;;
    no-database) STUB_PSQL="" ;;
    no-terminal) : ;;
    ordered) STUB_LOG="$tree/order" STUB_CONFIRM=yes STUB_FAIL_TARGET=prisma-sync ;;
    tty-yes | tty-no | tty-empty) STUB_LOG="$tree/order" STUB_CONFIRM=tty STUB_FAIL_TARGET=prisma-sync ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

pick_where() {
  case "$1" in
    none) where="$ROOT" ;;
    no-env) make_tree; where="$tree" ;;
    stub-*) make_sandbox "${1#stub-}"; where="$tree" ;;
    *) fail "unknown env: $1" ;;
  esac
}

# Runs one command in the tree. A `stub-tty-*` row is driven through a pseudo-terminal with its answer on
# stdin, exactly as the destructive harness does, so both streams end up in one file.
run_cmd() {
  local env="$1" cmd="$2" answer=""
  case "$env" in
    stub-tty-yes) answer="yes" ;;
    stub-tty-no) answer="no" ;;
    stub-tty-empty) answer="" ;;
  esac
  local code=0
  if [[ "$env" == stub-tty-* ]]; then
    printf '%s\n' "$answer" | script -qec "$cmd" /dev/null >"$workdir/stdout" 2>&1 || code=$?
    : >"$workdir/stderr"
  else
    bash -c "$cmd" >"$workdir/stdout" 2>"$workdir/stderr" || code=$?
  fi
  return "$code"
}

capture_leaf() {
  local leaf="$1" row verb env ref argv code where
  while IFS=$'\t' read -r row verb env ref _; do
    read -r -a argv <<<"$ref"
    mkdir -p "$CAPTURES/$row"
    pick_where "$env"
    workdir="$(mktemp -d)"
    set +e
    run_cmd "$env" "cd '$where' && PATH='$where/bin:$PATH' STUB_RUNNING='$STUB_RUNNING' STUB_PSQL='$STUB_PSQL' STUB_LOG='$STUB_LOG' STUB_FAIL_TARGET='$STUB_FAIL_TARGET' CONFIRM_DB_MIGRATE='$STUB_CONFIRM' bash '$where/${argv[0]}' ${argv[*]:1}"
    code=$?
    set -e
    sed "s#$where#<tree>#g" "$workdir/stdout" >"$CAPTURES/$row/stdout"
    sed "s#$where#<tree>#g" "$workdir/stderr" >"$CAPTURES/$row/stderr"
    if [[ -n "$STUB_LOG" && -f "$STUB_LOG" ]]; then sed "s#$where#<tree>#g" "$STUB_LOG" >"$CAPTURES/$row/order"; else : >"$CAPTURES/$row/order"; fi
    rm -rf "$workdir"
    workdir=""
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
  pick_where "$env"
  set +e
  run_cmd "$env" "cd '$where' && PATH='$where/bin:$PATH' STUB_RUNNING='$STUB_RUNNING' STUB_PSQL='$STUB_PSQL' STUB_LOG='$STUB_LOG' STUB_FAIL_TARGET='$STUB_FAIL_TARGET' CONFIRM_DB_MIGRATE='$STUB_CONFIRM' CMS_REPO_ROOT='$where' '$DB_BIN' '$verb' ${argv[*]}"
  code=$?
  set -e
  sed "s#$where#<tree>#g" "$workdir/stdout" >"$workdir/stdout.n"
  sed "s#$where#<tree>#g" "$workdir/stderr" >"$workdir/stderr.n"
  if [[ -n "$STUB_LOG" && -f "$STUB_LOG" ]]; then sed "s#$where#<tree>#g" "$STUB_LOG" >"$workdir/order.n"; else : >"$workdir/order.n"; fi
  if ! cmp -s "$CAPTURES/$row/order" "$workdir/order.n"; then
    echo "DIFF $row: order differs"
    diff -u "$CAPTURES/$row/order" "$workdir/order.n" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$CAPTURES/$row/stdout" "$workdir/stdout.n"; then
    echo "DIFF $row: stdout differs"
    diff -u "$CAPTURES/$row/stdout" "$workdir/stdout" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$CAPTURES/$row/stderr" "$workdir/stderr.n"; then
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
