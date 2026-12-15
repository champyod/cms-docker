#!/usr/bin/env bash
# The twin rule (R.2.6) for one service. The definition lives in verify/twin/RULE.md.
# Exit 0 only when all three clauses are proven; every clause without evidence is named, not passed.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly SPEC="$HERE/spec/rust-migration.toml"
readonly TWINS="$HERE/../docker-compose.rust-twins.yml"
readonly CAPTURES="$HERE/rpc/captures"

SERVICE=""
PYTHON_ADDR=""
RUST_ADDR=""
FAILED=0
CLOSED=0

usage() {
  cat <<'USAGE'
verify/twin.sh <service> [python-addr] [rust-addr]

Applies the twin rule to <service> (a compose service name, e.g. scoring-service).
Addresses default to what the measurement spec and the twin override publish.
USAGE
}

ok() { echo "ok $1"; }
missing() {
  echo "MISSING $1" >&2
  FAILED=1
}
differs() {
  echo "DIFF $1" >&2
  FAILED=1
}

python_port() {
  awk -v service="$SERVICE" '
    /^\[\[services\.list\]\]/ { name = ""; next }
    /^name = / {
      name = $0
      sub(/^name = "/, "", name)
      sub(/"$/, "", name)
      next
    }
    /^port = / {
      port = $0
      sub(/^port = /, "", port)
      if (name == service) { print port; exit }
    }' "$SPEC"
}

rust_port() {
  awk -v block="  ${SERVICE}-twin:" '
    $0 == block { found = 1; next }
    found && /^  [a-z0-9-]+:$/ { exit }
    found && /^      - "/ {
      value = $0
      gsub(/[",]/, "", value)
      gsub(/\$\{[A-Za-z_][A-Za-z0-9_]*:-/, "", value)
      gsub(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/, "", value)
      gsub(/}/, "", value)
      count = split(value, fields, ":")
      print fields[count - 1]
      exit
    }' "$TWINS"
}

port_is_open() {
  local port=$1
  (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null
}

send_frame() {
  local addr=$1
  local payload=$2
  local reply=""
  exec 3<>"/dev/tcp/${addr%%:*}/${addr##*:}" || return 1
  printf '%s\r\n' "$payload" >&3
  IFS= read -r -d $'\n' reply <&3 || true
  exec 3>&- 3<&-
  printf '%s' "${reply%$'\r'}"
}

resolve_addresses() {
  local python_port_value rust_port_value
  python_port_value="$(python_port)"
  rust_port_value="$(rust_port)"
  if [[ -z "$PYTHON_ADDR" ]]; then
    if [[ -z "$python_port_value" ]]; then
      missing "python twin address: $SERVICE is not in the measurement spec"
      return 1
    fi
    PYTHON_ADDR="127.0.0.1:$python_port_value"
  fi
  if [[ -z "$RUST_ADDR" ]]; then
    if [[ -z "$rust_port_value" ]]; then
      missing "rust twin address: no $SERVICE-twin block in docker-compose.rust-twins.yml"
      return 1
    fi
    RUST_ADDR="127.0.0.1:$rust_port_value"
  fi
  echo "python $PYTHON_ADDR, rust $RUST_ADDR"
}

check_reachable() {
  local python_port_value rust_port_value
  python_port_value="${PYTHON_ADDR##*:}"
  rust_port_value="${RUST_ADDR##*:}"
  if port_is_open "$python_port_value"; then
    ok "python twin answers on $PYTHON_ADDR"
  else
    missing "python twin is down on $PYTHON_ADDR"
  fi
  if port_is_open "$rust_port_value"; then
    ok "rust twin answers on $RUST_ADDR"
  else
    missing "rust twin is down on $RUST_ADDR"
  fi
}

check_bytes() {
  local capture_dir="$CAPTURES/$SERVICE"
  if [[ ! -d "$capture_dir" ]]; then
    missing "clause 1 (same bytes): no captured corpus for $SERVICE"
    return 0
  fi
  local responses
  responses="$(find "$capture_dir" -name '*.resp' | wc -l | tr -d ' ')"
  if [[ "$responses" -eq 0 ]]; then
    missing "clause 1 (same bytes): the corpus for $SERVICE holds no responses"
    return 0
  fi
  local request_file name python_reply rust_reply
  for request_file in "$capture_dir"/*.req; do
    name="$(basename "$request_file" .req)"
    python_reply="$(send_frame "$PYTHON_ADDR" "$(cat "$request_file")")" || true
    rust_reply="$(send_frame "$RUST_ADDR" "$(cat "$request_file")")" || true
    if [[ "$python_reply" == "$rust_reply" ]]; then
      ok "clause 1: $name is byte-equal"
    else
      differs "clause 1: $name differs (python '$python_reply' vs rust '$rust_reply')"
    fi
  done
}

check_failure_paths() {
  local capture_dir="$CAPTURES/$SERVICE"
  if [[ ! -d "$capture_dir" ]]; then
    missing "clause 3 (failure paths): no corpus to take the secret value from"
    return 0
  fi
  if [[ ! -f "$capture_dir/captures.json" ]]; then
    missing "clause 3 (failure paths): no corpus index for $SERVICE"
    return 0
  fi
  local secret wrong_frame unknown_frame
  secret="$(sed -nE 's/.*"secret_value": "([^"]*)".*/\1/p' "$capture_dir/captures.json")"
  wrong_frame='{"__id": 90, "__method": "echo", "__data": {"string": "x"}, "__secret": "not-the-secret"}'
  unknown_frame="$(printf '{"__id": 91, "__method": "no_such_method", "__data": {}, "__secret": "%s"}' "$secret")"
  local python_wrong rust_wrong python_unknown rust_unknown
  python_wrong="$(send_frame "$PYTHON_ADDR" "$wrong_frame")" || true
  rust_wrong="$(send_frame "$RUST_ADDR" "$wrong_frame")" || true
  python_unknown="$(send_frame "$PYTHON_ADDR" "$unknown_frame")" || true
  rust_unknown="$(send_frame "$RUST_ADDR" "$unknown_frame")" || true
  if [[ "$python_wrong" == "$rust_wrong" ]]; then
    ok "clause 3: a wrong secret is refused identically"
  else
    differs "clause 3: wrong-secret refusal differs"
  fi
  if [[ "$python_unknown" == "$rust_unknown" ]]; then
    ok "clause 3: an unknown method is reported identically"
  else
    differs "clause 3: unknown-method text differs"
  fi
}

check_state() {
  local state_script="$HERE/data/twin-state.sh"
  if [[ ! -f "$state_script" ]]; then
    missing "clause 2 (same state): no fixture run is wired up (verify/data/twin-state.sh absent)"
    return
  fi
  if [[ -z "$PYTHON_ADDR" || -z "$RUST_ADDR" ]]; then
    missing "clause 2 (same state): a side is down, so no state can be compared"
    return
  fi
  if TWIN_PYTHON_ADDR="$PYTHON_ADDR" TWIN_RUST_ADDR="$RUST_ADDR" bash "$state_script" "$SERVICE"; then
    ok "clause 2: the database state matches"
  else
    differs "clause 2: the database state differs"
  fi
}

main() {
  SERVICE="${1:-}"
  PYTHON_ADDR="${2:-}"
  RUST_ADDR="${3:-}"
  if [[ -z "$SERVICE" ]]; then
    usage
    exit 2
  fi
  if ! resolve_addresses; then
    CLOSED=1
    check_state
    echo "twin: $SERVICE has no twin to compare"
    exit 1
  fi
  if [[ "$CLOSED" -eq 0 ]]; then
    check_reachable
    check_bytes
    check_failure_paths
    check_state
  fi
  if [[ "$FAILED" -ne 0 ]]; then
    echo "twin: $SERVICE does not satisfy the rule" >&2
    exit 1
  fi
  echo "twin: $SERVICE satisfies the rule"
}

main "$@"
