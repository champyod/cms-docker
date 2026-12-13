#!/usr/bin/env bash
# R.2.2: replay every captured method request through the Rust twin and require the reply bytes
# the Python service sent for it. Prints `n/n equal`; a single differing byte exits non-zero.
# The corpus is recorded by verify/rpc/capture-methods.sh from a live Python service.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BACKEND="$HERE/../../backend"
readonly CORPUS="${1:-$HERE/captures/log-service-methods}"

usage() {
  cat <<'USAGE'
verify/rpc/parity.sh [corpus-dir]

Replays every captured request through the Rust LogService peer of cms-rpc and diffs the reply
against the captured bytes. The corpus defaults to verify/rpc/captures/log-service-methods.
USAGE
}

main() {
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    usage
    exit 0
  fi
  if [[ ! -f "$CORPUS/captures.json" ]]; then
    echo "parity: no corpus at $CORPUS" >&2
    usage >&2
    exit 2
  fi
  ( cd "$BACKEND" && cargo build -q -p cms-rpc --bin cms-rpc-parity )
  "$BACKEND/target/debug/cms-rpc-parity" "$CORPUS"
}

main "$@"
