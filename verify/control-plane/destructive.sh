#!/usr/bin/env bash
# R.7.5 proof: the destructive teardown's gate answers the same way in Rust as in the shell — the same exit
# code and the same words, for a terminal that answers yes, no or nothing, a caller with no terminal, an
# explicit authorisation, and a shape with an extra argument.
#
# Captured here, never in the gate step: `capture` runs the shell reference for every row and stores its
# answers under `destructive/`. `check` runs the Rust binary for the same rows and compares.
#
# The gate never invokes docker: every row exits before the teardown would start, which is the property the
# rows are chosen for. A row that reached the teardown would fail on its own output.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
ROOT="$(cd "$HERE/../.." && pwd)"
readonly ROOT
readonly CASES="$HERE/destructive-cases.tsv"
readonly CAPTURES="$HERE/destructive"
readonly BACKEND="$ROOT/backend"
readonly BIN="$BACKEND/target/debug/cms-db-guard"

fail() {
  echo "destructive: $1" >&2
  exit 2
}

normalise() {
  tr -d '\r' <"$1"
}

# The shell answers: the guard for an exact shape, the shim's own arity refusal for an extra argument.
reference_command() {
  local verb="$1" extra="$2"
  if [[ "$extra" == "yes" ]]; then
    printf './cms db %s extra\n' "$verb"
  else
    printf 'bash scripts/__db_destroy_guard.sh db-%s\n' "$verb"
  fi
}

# Either the binary itself or the path the operator runs: `./cms` carries its own routing, so a row that
# goes through it proves the shim reaches the same answer as the guard alone.
rust_command() {
  local verb="$1" extra="$2" via="$3"
  local prefix="$BIN"
  [[ "$via" == "cms" ]] && prefix="./cms"
  if [[ "$extra" == "yes" ]]; then
    printf '%q db %s extra\n' "$prefix" "$verb"
  else
    printf '%q db %s\n' "$prefix" "$verb"
  fi
}

# One row, one implementation: writes code, out and err (err only when the run had no terminal, because a
# terminal merges both streams into one).
run_row() {
  local impl="$1" tty="$2" confirm="$3" verb="$4" extra="$5" stdin_kind="$6" via="$7" target="$8" command code
  case "$impl" in
    reference) command="$(reference_command "$verb" "$extra")" ;;
    rust) command="$(rust_command "$verb" "$extra" "$via")" ;;
    *) fail "unknown implementation $impl" ;;
  esac
  mkdir -p "$target"
  local confirm_env=()
  [[ "$confirm" == "yes" ]] && confirm_env=(CONFIRM_DB_DESTROY=yes)

  local stdin_source=/dev/null
  if [[ "$stdin_kind" == "EMPTY" ]]; then
    stdin_source="$(mktemp)"
  elif [[ "$stdin_kind" != "/dev/null" ]]; then
    stdin_source="$(mktemp)"
    printf '%s\n' "$stdin_kind" >"$stdin_source"
  fi

  code=0
  if [[ "$tty" == "tty" ]]; then
    # A pseudo-terminal is the only way either implementation sees a terminal; both are driven by it alike.
    env "${confirm_env[@]}" script -qec "$command" /dev/null <"$stdin_source" >"$target/out.raw" 2>&1 || code=$?
    [[ "$stdin_kind" == "EMPTY" || "$stdin_kind" != "/dev/null" ]] && rm -f "$stdin_source"
  else
    env "${confirm_env[@]}" bash -c "$command" <"$stdin_source" >"$target/out.raw" 2>"$target/err.raw" || code=$?
    [[ "$stdin_kind" == "EMPTY" ]] && rm -f "$stdin_source"
  fi
  printf '%s\n' "$code" >"$target/code"
  normalise "$target/out.raw" >"$target/out"
  rm -f "$target/out.raw"
  if [[ -e "$target/err.raw" ]]; then
    normalise "$target/err.raw" >"$target/err"
    rm -f "$target/err.raw"
  fi
}

# The shell reference was retired once the Rust guard matched all its rows; the committed answers under
# `destructive/` are the contract now, so capture refuses rather than inventing a new reference.
reference_present() {
  [[ -f "$ROOT/scripts/__db_destroy_guard.sh" ]] || fail "the shell reference is retired; the committed answers are the contract"
}

capture_all() {
  reference_present
  local name tty confirm verb extra stdin_kind via
  while IFS=$'\t' read -r name tty confirm verb extra stdin_kind via; do
    [[ -n "$name" ]] || continue
    run_row reference "$tty" "$confirm" "$verb" "$extra" "$stdin_kind" "$via" "$CAPTURES/$name"
    printf 'destructive: captured %s (exit %s)\n' "$name" "$(cat "$CAPTURES/$name/code")"
  done <"$CASES"
}

compare_row() {
  local name="$1" tty="$2" confirm="$3" verb="$4" extra="$5" stdin_kind="$6" via="$7" work status=0
  work="$(mktemp -d)"
  run_row rust "$tty" "$confirm" "$verb" "$extra" "$stdin_kind" "$via" "$work"
  if [[ "$(cat "$work/code")" != "$(cat "$CAPTURES/$name/code")" ]]; then
    echo "destructive: $name exit $(cat "$work/code"), expected $(cat "$CAPTURES/$name/code")" >&2
    status=1
  fi
  if ! diff -u "$CAPTURES/$name/out" "$work/out" >"/tmp/destructive-out.$$" 2>&1; then
    echo "destructive: $name stdout differs" >&2
    head -20 "/tmp/destructive-out.$$" >&2
    status=1
  fi
  if [[ -e "$CAPTURES/$name/err" ]]; then
    if ! diff -u "$CAPTURES/$name/err" "$work/err" >"/tmp/destructive-err.$$" 2>&1; then
      echo "destructive: $name stderr differs" >&2
      head -20 "/tmp/destructive-err.$$" >&2
      status=1
    fi
  fi
  rm -f "/tmp/destructive-out.$$" "/tmp/destructive-err.$$"
  rm -rf "$work"
  [[ "$status" -eq 0 ]] || return 1
  printf 'destructive: %s equal (exit %s)\n' "$name" "$(cat "$CAPTURES/$name/code")"
}

check_all() {
  ( cd "$BACKEND" && cargo build --quiet -p cms-guard --bin cms-db-guard ) ||
    fail "cannot build the Rust guard"
  local name tty confirm verb extra stdin_kind via rows=0
  while IFS=$'\t' read -r name tty confirm verb extra stdin_kind via; do
    [[ -n "$name" ]] || continue
    compare_row "$name" "$tty" "$confirm" "$verb" "$extra" "$stdin_kind" "$via" || exit 1
    rows=$((rows + 1))
  done <"$CASES"
  [[ "$rows" -gt 0 ]] || fail "no rows in $CASES"
  echo "destructive: $rows row(s) equal"
}

main() {
  cd "$ROOT"
  case "${1:-}" in
    capture) capture_all ;;
    check) check_all ;;
    *) fail "usage: destructive.sh capture|check" ;;
  esac
}

main "$@"
