#!/usr/bin/env bash
# Re-records or re-verifies the RPC frame corpus against a live service of the same build.
# The corpus is what a Rust twin must reproduce byte-for-byte; this script is how it was made.
# A .req/.resp file holds the exact bytes on the wire: one JSON object, CRLF terminated,
# limit 1048576 bytes measured with the terminator (src/cms/io/rpc.py).

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly CAPTURES="$HERE/captures"
readonly MAX_MESSAGE_SIZE=1048576
readonly OVERSIZE_PAYLOAD=$((MAX_MESSAGE_SIZE + 1))

usage() {
  cat <<'USAGE'
verify/rpc/capture.sh <service> <host> <port> [--verify|--write]

  --verify (default)  stream each recorded request and diff the reply against the committed capture
  --write             re-record the replies from the live service
USAGE
}

reply_to_file() {
  local request_file=$1
  local reply=""
  exec 3<>"/dev/tcp/$HOST/$PORT" || return 1
  cat "$request_file" >&3
  IFS= read -r -d $'\n' reply <&3 || true
  exec 3>&- 3<&-
  printf '%s' "${reply%$'\r'}"
}

reply_to_payload() {
  local payload=$1
  local reply=""
  exec 3<>"/dev/tcp/$HOST/$PORT" || return 1
  printf '%s\r\n' "$payload" >&3
  IFS= read -r -d $'\n' reply <&3 || true
  exec 3>&- 3<&-
  printf '%s' "${reply%$'\r'}"
}

verify_with_response() {
  local name=$1
  local request_file="$CAPTURES/$SERVICE/$name.req"
  local reply_file="$CAPTURES/$SERVICE/$name.resp"
  local reply actual
  reply="$(reply_to_file "$request_file")"
  if [[ "$MODE" == "--write" ]]; then
    printf '%s\r\n' "$reply" > "$reply_file"
    echo "wrote $name"
    return 0
  fi
  actual="$(mktemp)"
  printf '%s\r\n' "$reply" > "$actual"
  if cmp -s "$reply_file" "$actual"; then
    echo "ok $name"
  else
    echo "DIFF $name"
    diff <(od -c "$reply_file") <(od -c "$actual") | head -12
    FAILED=1
  fi
  rm -f "$actual"
}

verify_without_response() {
  local name=$1
  local reply
  reply="$(reply_to_file "$CAPTURES/$SERVICE/$name.req")"
  if [[ -n "$reply" ]]; then
    echo "DIFF $name: expected no frame, got $reply"
    FAILED=1
    return 0
  fi
  echo "ok $name (no frame, as captured)"
}

verify_oversize() {
  local padding payload reply
  padding="$(head -c "$OVERSIZE_PAYLOAD" /dev/zero | tr '\0' 'x')"
  payload="{\"__id\": 7, \"__method\": \"echo\", \"__data\": {\"string\": \"$padding\"}, \"__secret\": \"$SECRET_VALUE\"}"
  reply="$(reply_to_payload "$payload")"
  if [[ -n "$reply" ]]; then
    echo "DIFF oversize: expected no frame, got ${#reply} bytes"
    FAILED=1
    return 0
  fi
  echo "ok oversize (no frame, as captured)"
}

main() {
  SERVICE="${1:-}"
  HOST="${2:-}"
  PORT="${3:-}"
  MODE="${4:---verify}"
  if [[ -z "$SERVICE" || -z "$HOST" || -z "$PORT" ]]; then
    usage
    exit 2
  fi
  case "$MODE" in
    --verify|--write) ;;
    *) echo "unknown mode '$MODE'" >&2; usage >&2; exit 2 ;;
  esac
  [[ -d "$CAPTURES/$SERVICE" ]] || { echo "no captures for '$SERVICE'" >&2; exit 2; }
  SECRET_VALUE="$(sed -nE 's/.*"secret_value": "([^"]*)".*/\1/p' "$CAPTURES/$SERVICE/captures.json")"
  FAILED=0
  verify_with_response echo_ok
  verify_with_response echo_wrong_secret
  verify_with_response echo_no_secret_field
  verify_with_response unknown_method
  verify_with_response last_messages
  verify_without_response missing_data
  verify_oversize
  if [[ "$FAILED" -ne 0 ]]; then
    echo "capture verification failed" >&2
    exit 1
  fi
  echo "capture verification passed"
}

main "$@"
