#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
# R.2.2: record or re-verify the full measured RPC method list for one service.
# The corpus is what a Rust twin must reproduce byte-for-byte; this script is how it was made.
# LogService's measured list is echo, quit, start_backdoor, stop_backdoor, Log and last_messages:
# four inherited from src/cms/io/service.py and two its own in src/cms/service/LogService.py,
# as verify/spec/rust-migration.toml records them. Frames run in manifest order against one
# process, because Log fills the last_messages deque that last_messages then returns, and quit
# is last because it stops the peer. Everything throwaway: own network, loopback port, no volume.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly CAPTURES="$HERE/captures/log-service-methods"
readonly MANIFEST="$CAPTURES/captures.json"
readonly SPEC="$HERE/../spec/rust-migration.toml"
readonly IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"
readonly CONTAINER="cms-rpc-method-capture"
readonly NET="cms-rpc-method-net"
readonly HOST="127.0.0.1"
readonly PORT="${RPC_CAPTURE_PORT:-29300}"
readonly INNER_PORT=29000
readonly READ_TIMEOUT=15
readonly UP_TRIES=40
readonly SERVICE_COMMAND='sudo mkdir -p /tmp/cms-log && sudo chown -R cmsuser:cmsuser /tmp/cms-log; cmsLogService 0'

# shellcheck source=./method-frames.sh
source "$HERE/method-frames.sh"
# shellcheck source=./throwaway-stack.sh
source "$HERE/throwaway-stack.sh"

MODE=""
SECRET=""
TEMP_DIR=""
FAILED=0

usage() {
  cat <<'USAGE'
verify/rpc/capture-methods.sh [--verify|--write]

  --verify (default)  stream every recorded request to a live Python LogService and diff the
                      reply against the committed capture
  --write             re-record the requests and replies from a live Python LogService
USAGE
}

fail() {
  echo "capture: $1" >&2
  exit 2
}

cleanup() {
  stack_cleanup "$CONTAINER" "$NET" "${TEMP_DIR:-}"
}

trap cleanup EXIT

send_payload() {
  local payload=$1 reply=""
  if ! exec 3<>"/dev/tcp/$HOST/$PORT"; then
    fail "cannot connect to $HOST:$PORT"
  fi
  printf '%s\r\n' "$payload" >&3
  IFS= read -r -d $'\n' -t "$READ_TIMEOUT" reply <&3 || true
  exec 3>&- 3<&-
  printf '%s' "${reply%$'\r'}"
}

record_frame() {
  local name=$1 payload=$2 reply
  reply="$(send_payload "$payload")"
  printf '%s\r\n' "$payload" > "$CAPTURES/$name.req"
  printf '%s\r\n' "$reply" > "$CAPTURES/$name.resp"
  echo "wrote $name"
}

verify_frame() {
  local name=$1 payload=$2 expected actual reply
  expected="$CAPTURES/$name.resp"
  if [[ ! -f "$expected" ]]; then
    fail "no recorded reply for '$name'"
  fi
  if ! printf '%s\r\n' "$payload" | cmp -s - "$CAPTURES/$name.req"; then
    echo "DIFF $name: the recorded request differs from this script"
    FAILED=1
  fi
  reply="$(send_payload "$payload")"
  actual="$(mktemp)"
  printf '%s\r\n' "$reply" > "$actual"
  if cmp -s "$expected" "$actual"; then
    echo "ok $name"
  else
    echo "DIFF $name"
    diff <(od -c "$expected") <(od -c "$actual") | head -12
    FAILED=1
  fi
  rm -f "$actual"
}

check_manifest_order() {
  local scripted recorded
  scripted="$(frame_names)"
  recorded="$(sed -nE 's/.*"name": "([^"]+)".*/\1/p' "$MANIFEST")"
  if [[ "$scripted" != "$recorded" ]]; then
    echo "capture: $MANIFEST frame order differs from this script" >&2
    exit 2
  fi
}

measured_methods() {
  awk '
    /^path = / {
      path = $0
      sub(/^path = "/, "", path)
      sub(/"$/, "", path)
      next
    }
    /^methods = / {
      if (path == "src/cms/io/service.py" ||
          path == "src/cms/service/LogService.py") {
        line = $0
        sub(/^methods = \[/, "", line)
        sub(/\]$/, "", line)
        count = split(line, items, ",")
        for (i = 1; i <= count; i++) {
          item = items[i]
          gsub(/[" ]/, "", item)
          print item
        }
      }
      next
    }' "$SPEC"
}

coverage_guard() {
  local measured in_corpus missing total
  measured="$(measured_methods | sort -u)"
  if [[ -z "$measured" ]]; then
    echo "capture: no measured methods found in $SPEC" >&2
    FAILED=1
    return
  fi
  in_corpus="$(sed -nE 's/.*"__method": "([A-Za-z_]+)".*/\1/p' "$CAPTURES"/*.req | sort -u)"
  missing="$(comm -23 <(printf '%s\n' "$measured") <(printf '%s\n' "$in_corpus"))"
  if [[ -n "$missing" ]]; then
    echo "capture: the corpus does not cover: $(printf '%s' "$missing" | tr '\n' ' ')" >&2
    FAILED=1
    return
  fi
  total="$(printf '%s\n' "$measured" | wc -l | tr -d ' ')"
  echo "capture: all $total measured methods are in the corpus"
}

main() {
  MODE="${1:---verify}"
  case "$MODE" in
    --verify|--write) ;;
    *) echo "capture: unknown mode '$MODE'" >&2; usage >&2; exit 2 ;;
  esac
  command -v docker >/dev/null || fail "docker is not available"
  [[ -f "$MANIFEST" ]] || fail "missing $MANIFEST"
  SECRET="$(sed -nE 's/.*"secret_value": "([^"]*)".*/\1/p' "$MANIFEST")"
  [[ -n "$SECRET" ]] || fail "the manifest carries no secret_value"
  check_manifest_order
  if ss -ltn | awk '{print $4}' | grep -q ":$PORT$"; then
    fail "port $PORT is already in use; set RPC_CAPTURE_PORT"
  fi
  TEMP_DIR="$(mktemp -d)"
  stack_write_config "$TEMP_DIR" "$INNER_PORT" "$SECRET"
  stack_prepare "$CONTAINER" "$NET"
  stack_start "$CONTAINER" "$NET" "$HOST" "$PORT" "$INNER_PORT" "$IMAGE" "$TEMP_DIR" "$SERVICE_COMMAND"
  if ! stack_wait_until_up "$CONTAINER" "$UP_TRIES"; then
    fail "the Python service did not come up"
  fi
  echo "python LogService up on $HOST:$PORT"
  local name payload frames
  frames=0
  while IFS= read -r name; do
    payload="$(payload_for "$name" "$SECRET")"
    case "$MODE" in
      --write) record_frame "$name" "$payload" ;;
      --verify) verify_frame "$name" "$payload" ;;
    esac
    frames=$((frames + 1))
  done < <(frame_names)
  coverage_guard
  cleanup
  if ! stack_ensure_gone "$CONTAINER" "$NET" "$TEMP_DIR"; then
    FAILED=1
  fi
  TEMP_DIR=""
  if [[ "$FAILED" -ne 0 ]]; then
    echo "method capture failed" >&2
    exit 1
  fi
  echo "method capture passed: $frames frames for LogService"
}

main "$@"
