#!/usr/bin/env bash
# Addresses either Scoring twin on the dev stack, so one test can run against both stacks.
# Container names and ports mirror docker-compose.yml and docker-compose.rust-twins.yml;
# change them there and here in the same commit, or the twin check addresses the wrong port.

set -euo pipefail

readonly SERVICE_TYPE="ScoringService"
readonly SERVICE_SHARD="${SCORING_SERVICE_SHARD:-0}"
readonly CONTAINER_PORT=28500
readonly PYTHON_HOST_PORT=28500
readonly RUST_HOST_PORT=28501

usage() {
  cat <<'USAGE'
verify/twin/scoring.sh <python|rust> [target|status]

  target   print that twin's container, host port and RPC coordinates
  status   exit 0 when that twin's port answers, exit 3 when it is down
USAGE
}

host_port_of() {
  case "$1" in
    python) printf '%s' "$PYTHON_HOST_PORT" ;;
    rust) printf '%s' "$RUST_HOST_PORT" ;;
    *) return 2 ;;
  esac
}

container_of() {
  case "$1" in
    python) printf 'cms-scoring-service' ;;
    rust) printf 'cms-scoring-service-twin' ;;
    *) return 2 ;;
  esac
}

port_is_open() {
  local port=$1
  (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null
}

main() {
  local twin="${1:-}"
  local verb="${2:-target}"
  local host_port container
  case "$twin" in
    python|rust) ;;
    "")
      usage
      exit 2
      ;;
    *)
      echo "unknown twin '$twin'" >&2
      usage >&2
      exit 2
      ;;
  esac
  host_port="$(host_port_of "$twin")"
  container="$(container_of "$twin")"
  case "$verb" in
    target)
      printf '%s container=%s host=127.0.0.1:%s container_port=%s coordinates=%s:%s\n' \
        "$twin" "$container" "$host_port" "$CONTAINER_PORT" "$SERVICE_TYPE" "$SERVICE_SHARD"
      ;;
    status)
      if port_is_open "$host_port"; then
        printf '%s up on 127.0.0.1:%s\n' "$twin" "$host_port"
        exit 0
      fi
      printf '%s down on 127.0.0.1:%s\n' "$twin" "$host_port"
      exit 3
      ;;
    *)
      echo "unknown verb '$verb'" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
