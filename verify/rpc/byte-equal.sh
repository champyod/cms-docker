#!/usr/bin/env bash
# Replays the captured Python corpus through the Rust codec and requires identical bytes.
# A red run here is a red codec: the corpus is what a Rust twin must reproduce (R.2.1, R.2.6).

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BACKEND="$HERE/../../backend"

usage() {
  cat <<'USAGE'
verify/rpc/byte-equal.sh [service]

Re-encodes every committed .resp frame through cms-rpc and diffs it against the captured bytes.
USAGE
}

main() {
  local service="${1:-log-service}"
  local capture_dir="$HERE/captures/$service"
  if [[ ! -d "$capture_dir" ]]; then
    echo "no captures for '$service'" >&2
    usage >&2
    exit 2
  fi
  local responses
  responses="$(find "$capture_dir" -name '*.resp' | wc -l | tr -d ' ')"
  echo "replaying $responses captured responses for $service"
  ( cd "$BACKEND" && cargo test -p cms-rpc --test frames -- --nocapture 2>&1 | grep -E "^ok |test result" )
  echo "byte-equal: every captured response re-encodes identically"
}

main "$@"
