#!/usr/bin/env bash
# The control plane's own answers: what the shell `./cms` printed for a verb, replayed against the Rust
# CLI. The capture is taken from the shell — never from the binary under test — so a change on either
# side shows up as a difference.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly CAPTURES="$HERE/answers"
readonly SHELL_CLI="${CMS_CLI:-$ROOT/cms}"
readonly HELP_BIN="${CMS_HELP_BIN:-$ROOT/backend/target/debug/cms-help}"
readonly DB_BIN="${CMS_DB_BIN:-$ROOT/backend/target/debug/cms-db}"
readonly VERIFY_BIN="${CMS_VERIFY_BIN:-$ROOT/backend/target/debug/cms-verify}"

fail() {
  echo "answers: $1" >&2
  exit 2
}

workdir=""
cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
}
trap cleanup EXIT

capture_shape() {
  local name="$1" code
  shift
  mkdir -p "$CAPTURES/$name"
  set +e
  bash "$SHELL_CLI" "$@" >"$CAPTURES/$name/stdout" 2>"$CAPTURES/$name/stderr"
  code=$?
  set -e
  printf '%s\n' "$code" >"$CAPTURES/$name/exit"
  printf 'answers: captured %s (exit %s)\n' "$name" "$code"
}

# `db init`'s pre-database refusals are the script's words; capture them from the script itself, never from
# the binary that now answers them.
capture_script() {
  local name="$1" code
  shift
  mkdir -p "$CAPTURES/$name"
  set +e
  ( cd "$ROOT" && bash "$@" ) >"$CAPTURES/$name/stdout" 2>"$CAPTURES/$name/stderr"
  code=$?
  set -e
  printf '%s\n' "$code" >"$CAPTURES/$name/exit"
  printf 'answers: captured %s from the script (exit %s)\n' "$name" "$code"
}

# `help` is not re-captured: its reference is the text the shell printed before the move, and the shim now
# execs the binary — capturing it again would compare the binary with itself.
capture_all() {
  capture_script db-init-no-env scripts/__cms-db-init.sh
  capture_shape db-create-bad db create Demo
  capture_shape db-create-reserved db create postgres
  capture_shape db-create-dry-bad db create Demo --dry-run
  capture_shape db-rename-bad-source db rename Demo x
  capture_shape db-rename-bad-target db rename x Demo
  capture_shape db-rename-same db rename same same
  capture_shape db-create-arity db create a b
  capture_shape db-rename-arity db rename a
  capture_shape db-create-help db create --help
}

compare() {
  local name="$1" code="$2" failed=0
  if ! cmp -s "$CAPTURES/$name/stdout" "$workdir/stdout"; then
    echo "DIFF $name: stdout differs"
    diff -u "$CAPTURES/$name/stdout" "$workdir/stdout" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$CAPTURES/$name/stderr" "$workdir/stderr"; then
    echo "DIFF $name: stderr differs"
    diff -u "$CAPTURES/$name/stderr" "$workdir/stderr" | head -20 || true
    failed=1
  fi
  if [[ "$code" != "$(cat "$CAPTURES/$name/exit")" ]]; then
    echo "DIFF $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"
    failed=1
  fi
  [[ "$failed" -eq 0 ]] && printf 'answers: %s matches the shell\n' "$name"
  return "$failed"
}

check_shape() {
  local name="$1" bin="$2" code rc
  shift 2
  [[ -x "$bin" ]] || fail "not built: $bin"
  workdir="$(mktemp -d)"
  set +e
  ( cd "$ROOT" && CMS_REPO_ROOT="$ROOT" "$bin" "$@" >"$workdir/stdout" 2>"$workdir/stderr" )
  code=$?
  set -e
  compare "$name" "$code"
  rc=$?
  rm -rf "$workdir"
  workdir=""
  return "$rc"
}

check() {
  local failed=0
  check_shape help "$HELP_BIN" || failed=1
  check_shape verify-none "$VERIFY_BIN" || failed=1
  check_shape verify-nope "$VERIFY_BIN" nope || failed=1
  check_shape db-create-dry "$DB_BIN" create demo --dry-run || failed=1
  check_shape db-rename-dry "$DB_BIN" rename one two --dry-run || failed=1
  check_shape db-create-none "$DB_BIN" create || failed=1
  check_shape db-use-none "$DB_BIN" use || failed=1
  check_shape db-use-bad "$DB_BIN" use 'bad!name' || failed=1
  check_shape db-use-unknown "$DB_BIN" use nosuch || failed=1
  check_shape db-init-no-env "$DB_BIN" init || failed=1
  check_shape db-create-bad "$DB_BIN" create Demo || failed=1
  check_shape db-create-reserved "$DB_BIN" create postgres || failed=1
  check_shape db-create-dry-bad "$DB_BIN" create Demo --dry-run || failed=1
  check_shape db-rename-bad-source "$DB_BIN" rename Demo x || failed=1
  check_shape db-rename-bad-target "$DB_BIN" rename x Demo || failed=1
  check_shape db-rename-same "$DB_BIN" rename same same || failed=1
  check_shape db-create-arity "$DB_BIN" create a b || failed=1
  check_shape db-rename-arity "$DB_BIN" rename a || failed=1
  check_shape db-create-help "$DB_BIN" create --help || failed=1
  return "$failed"
}

main() {
  case "${1:-}" in
    capture) capture_all ;;
    check) check ;;
    *) fail "usage: answers.sh capture|check" ;;
  esac
}

main "$@"
