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

fail() {
  echo "answers: $1" >&2
  exit 2
}

workdir=""
cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
}
trap cleanup EXIT

capture_help() {
  mkdir -p "$CAPTURES/help"
  local code
  set +e
  bash "$SHELL_CLI" help >"$CAPTURES/help/stdout" 2>"$CAPTURES/help/stderr"
  code=$?
  set -e
  printf '%s\n' "$code" >"$CAPTURES/help/exit"
  printf 'answers: captured help (exit %s)\n' "$code"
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

check() {
  [[ -x "$HELP_BIN" ]] || fail "the verb table is not built at $HELP_BIN"
  workdir="$(mktemp -d)"
  local code
  set +e
  "$HELP_BIN" >"$workdir/stdout" 2>"$workdir/stderr"
  code=$?
  set -e
  compare help "$code"
}

main() {
  case "${1:-}" in
    capture) capture_help ;;
    check) check ;;
    *) fail "usage: answers.sh capture|check" ;;
  esac
}

main "$@"
