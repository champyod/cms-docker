#!/usr/bin/env bash
# Three auth cases for the Rust RPC server, plus a scan proving the secret never reaches the log.
# R.2.3: an unset secret refuses every call, a wrong secret gets the captured refusal text, and the
# secret value appears in no log line.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BACKEND="$HERE/../../backend"
readonly PROBE="$BACKEND/target/debug/cms-rpc-serve"
readonly SECRET="capture-secret-8842"
readonly WRONG="not-the-secret"
readonly AUTH_FAILURE="RPC authentication failed."

TEMP_DIR="$(mktemp -d)"
PROBE_PID=""
PORT=""
FAILED=0

cleanup() {
  stop_probe
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

ok() { echo "ok $1"; }
fail() {
  echo "DIFF $1" >&2
  FAILED=1
}

start_probe() {
  local log=$1
  local secret=$2
  if [[ -n "$secret" ]]; then
    CMS_RPC_SECRET="$secret" "$PROBE" 127.0.0.1:0 2> "$log" &
  else
    "$PROBE" 127.0.0.1:0 2> "$log" &
  fi
  PROBE_PID=$!
  local _
  for _ in $(seq 1 100); do
    if grep -q '^listening on ' "$log" 2>/dev/null; then
      PORT="$(sed -nE 's/^listening on 127\.0\.0\.1:([0-9]+)$/\1/p' "$log" | tail -1)"
      return 0
    fi
    sleep 0.05
  done
  echo "probe did not start listening" >&2
  return 1
}

stop_probe() {
  if [[ -n "$PROBE_PID" ]]; then
    kill "$PROBE_PID" 2>/dev/null || true
    wait "$PROBE_PID" 2>/dev/null || true
    PROBE_PID=""
  fi
}

send() {
  local payload=$1
  local reply=""
  exec 3<>"/dev/tcp/127.0.0.1/$PORT" || return 1
  printf '%s\r\n' "$payload" >&3
  IFS= read -r -d $'\n' reply <&3 || true
  exec 3>&- 3<&-
  printf '%s' "${reply%$'\r'}"
}

echo_frame() {
  printf '{"__id": %s, "__method": "echo", "__data": {"string": "hello"}, "__secret": "%s"}' "$1" "$2"
}

expect_refusal() {
  local name=$1
  local reply=$2
  if [[ "$reply" == *"$AUTH_FAILURE"* ]]; then
    ok "$name"
  else
    fail "$name: expected the auth refusal, got '$reply'"
  fi
}

check_unset_secret() {
  start_probe "$TEMP_DIR/no-secret.log" ""
  expect_refusal "unset secret refuses a call with a secret" "$(send "$(echo_frame 1 "$SECRET")")"
  expect_refusal "unset secret refuses a call without one" \
    "$(send '{"__id": 2, "__method": "echo", "__data": {"string": "hello"}}')"
  stop_probe
}

check_configured_secret() {
  start_probe "$TEMP_DIR/secret.log" "$SECRET"
  expect_refusal "wrong secret is refused" "$(send "$(echo_frame 3 "$WRONG")")"
  expect_refusal "missing secret is refused" \
    "$(send '{"__id": 4, "__method": "echo", "__data": {"string": "hello"}}')"
  local reply
  reply="$(send "$(echo_frame 5 "$SECRET")")"
  if [[ "$reply" == '{"__id": 5, "__data": "hello", "__error": null}' ]]; then
    ok "right secret answers"
  else
    fail "right secret: got '$reply'"
  fi
  stop_probe
}

check_log_scan() {
  local secret_hits refusals
  secret_hits="$(grep -r -- "$SECRET" "$TEMP_DIR" 2>/dev/null | wc -l | tr -d ' ' || true)"
  refusals="$(grep -r "refused a call" "$TEMP_DIR" 2>/dev/null | wc -l | tr -d ' ' || true)"
  if [[ "$secret_hits" -ne 0 ]]; then
    fail "the secret value appears in the log ($secret_hits hits)"
  else
    ok "the secret value appears in no log line"
  fi
  if [[ "$refusals" -lt 4 ]]; then
    fail "expected at least 4 refusal lines in the log, found $refusals"
  else
    ok "refusals are logged without the secret ($refusals lines)"
  fi
}

main() {
  if [[ ! -x "$PROBE" ]]; then
    echo "build the probe first: cargo build -p cms-rpc --bin cms-rpc-serve" >&2
    exit 2
  fi
  check_unset_secret
  check_configured_secret
  check_log_scan
  if [[ "$FAILED" -ne 0 ]]; then
    echo "auth: cases failed" >&2
    exit 1
  fi
  echo "auth: 3 cases pass"
}

main "$@"
