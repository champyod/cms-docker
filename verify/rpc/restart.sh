#!/usr/bin/env bash
# R.2.4: a Rust client against a live Python service, killed and restarted under it.
# Done means: the client reconnects within Python's own first-retry bound (base 0.5 s + up to 0.5 s
# jitter = 1.0 s), and no call is answered with a refusal.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BACKEND="$HERE/../../backend"
readonly CALLER="$BACKEND/target/debug/cms-rpc-call"
readonly IMAGE="ghcr.io/champyod/cms-docker-core:major-admin-panel"
readonly CONTAINER="cms-restart-probe"
readonly SECRET="capture-secret-placeholder"
readonly PORT="${RPC_RESTART_PORT:-29100}"
readonly RECONNECT_BOUND_MS=1000
readonly OUTAGE_SECONDS=2

TEMP_DIR="$(mktemp -d)"
CLIENT_PID=""

cleanup() {
  if [[ -n "$CLIENT_PID" ]]; then kill "$CLIENT_PID" 2>/dev/null || true; fi
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

write_config() {
  cat > "$TEMP_DIR/cms.toml" <<TOML
[global]
backdoor = false
file_log_debug = false
stream_log_detailed = false

[services]
LogService = [["0.0.0.0", 29000]]

[database]
url = "postgresql+psycopg2://cmsuser:pw@127.0.0.1:55432/cmsdb"

[rpc]
secret = "$SECRET"

[web_server]
secret_key = "capture-web-secret-8842"
TOML
}

start_service() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d --name "$CONTAINER" --hostname "$CONTAINER" \
    -p "127.0.0.1:$PORT:29000" \
    -v "$TEMP_DIR/cms.toml:/usr/local/etc/cms.toml:ro" \
    -e CMS_CONFIG=/usr/local/etc/cms.toml \
    "$IMAGE" /bin/bash -lc 'cmsLogService 0' >/dev/null
}

wait_until_up() {
  for _ in $(seq 1 200); do
    if docker logs "$CONTAINER" 2>&1 | grep -q 'up and running'; then
      return 0
    fi
    sleep 0.1
  done
  echo "service did not report ready" >&2
  return 1
}

first_ok_after() {
  local since_epoch=$1
  local start_epoch=$2
  local log=$3
  awk -v start="$start_epoch" -v since="$since_epoch" '
    match($0, /^t=([0-9]+) call ok/) {
      epoch = start + substr($0, RSTART + 2, RLENGTH - 10)
      if (epoch >= since) { print epoch; exit }
    }' "$log"
}

main() {
  if [[ ! -x "$CALLER" ]]; then
    echo "build the caller first: cargo build -p cms-rpc --bin cms-rpc-call" >&2
    exit 2
  fi
  if ss -ltn | awk '{print $4}' | grep -q ":$PORT$"; then
    echo "port $PORT is already in use" >&2
    exit 2
  fi
  write_config
  start_service
  wait_until_up
  echo "python service up on 127.0.0.1:$PORT"

  local start_epoch
  start_epoch="$(date +%s%3N)"
  CMS_RPC_SECRET="$SECRET" "$CALLER" "127.0.0.1:$PORT" 200 12000 > "$TEMP_DIR/client.log" 2>&1 &
  CLIENT_PID=$!
  sleep 3

  echo "killing the python service"
  docker kill "$CONTAINER" >/dev/null
  sleep "$OUTAGE_SECONDS"
  start_service
  wait_until_up
  local up_epoch
  up_epoch="$(date +%s%3N)"
  echo "python service back on 127.0.0.1:$PORT"

  wait "$CLIENT_PID" || true
  CLIENT_PID=""

  local failed_while_down refused first_ok total_ok
  failed_while_down="$(grep -c 'call failed disconnected' "$TEMP_DIR/client.log" || true)"
  refused="$(grep -c 'call refused' "$TEMP_DIR/client.log" || true)"
  first_ok="$(first_ok_after "$up_epoch" "$start_epoch" "$TEMP_DIR/client.log")"
  total_ok="$(grep -c 'call ok' "$TEMP_DIR/client.log" || true)"

  if [[ "$failed_while_down" -lt 2 ]]; then
    echo "DIFF the client did not report the outage (${failed_while_down} failed calls)" >&2
    exit 1
  fi
  if [[ "$refused" -ne 0 ]]; then
    echo "DIFF a call was refused while the secret was correct ($refused)" >&2
    exit 1
  fi
  if [[ -z "$first_ok" ]]; then
    echo "DIFF the client never reconnected after the restart" >&2
    exit 1
  fi
  local reconnect_ms=$((first_ok - up_epoch))
  if [[ "$reconnect_ms" -gt "$RECONNECT_BOUND_MS" ]]; then
    echo "DIFF reconnect took ${reconnect_ms} ms, above Python's ${RECONNECT_BOUND_MS} ms bound" >&2
    exit 1
  fi
  echo "ok outage reported by ${failed_while_down} failed calls"
  echo "ok reconnected in ${reconnect_ms} ms (bound ${RECONNECT_BOUND_MS} ms)"
  echo "ok ${total_ok} calls answered across the restart"
  echo "restart: client survived a service restart"
}

main "$@"
