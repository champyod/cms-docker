#!/usr/bin/env bash
# The `db` class's answers: what the shell printed for a shape, replayed against the Rust `cms-db`.
# The generic engine is `class.sh`; this wrapper keeps the class's own command and name so the gate step
# and every existing caller stay unchanged.
# A capture is taken from the script itself — never through `./cms`, whose shim now execs the binary under
# test — and a row is green only when stdout, stderr and the exit code are equal.
# The `db migrate` rows are check-only: their reference text used to come from the deleted migrate
# script, so `ref` now names the verb, `capture` is not a way to re-record them, and the existing
# captures under `db-class/` are the approved baseline.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ENGINE="$HERE/class.sh"

main() {
  local mode="${1:-}"
  [[ -n "$mode" ]] || mode="check"
  if [[ -n "${CMS_DB_BIN:-}" && -z "${CMS_CLASS_BIN:-}" ]]; then
    export CMS_CLASS_BIN="$CMS_DB_BIN"
  fi
  exec bash "$ENGINE" "$mode" --class db "${@:2}"
}

main "$@"
