#!/usr/bin/env bash
# The frames of the LogService method corpus: their run order and the request bytes for each.
# Sourced by verify/rpc/capture-methods.sh; `payload_for <name> <secret>` prints one request body.

SECRET_TOKEN="__SECRET_TOKEN__"

frame_names() {
  printf '%s\n' \
    echo_ok \
    echo_no_secret \
    echo_wrong_secret \
    start_backdoor_disabled \
    stop_backdoor_disabled \
    unknown_method \
    log_info \
    log_warning \
    log_warning_exc \
    last_messages \
    quit
}

emit() {
  local template=$1 secret=$2
  printf '%s' "${template/"$SECRET_TOKEN"/"$secret"}"
}

payload_for() {
  local secret=$2
  case "$1" in
    echo_ok)
      emit '{"__id": 10, "__method": "echo", "__data": {"string": "hello"}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    echo_no_secret)
      emit '{"__id": 11, "__method": "echo", "__data": {"string": "hello"}}' "$secret"
      ;;
    echo_wrong_secret)
      emit '{"__id": 12, "__method": "echo", "__data": {"string": "hello"}, "__secret": "wrong"}' "$secret"
      ;;
    start_backdoor_disabled)
      emit '{"__id": 13, "__method": "start_backdoor", "__data": {}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    stop_backdoor_disabled)
      emit '{"__id": 14, "__method": "stop_backdoor", "__data": {}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    unknown_method)
      emit '{"__id": 15, "__method": "no_such_method", "__data": {"string": "hello"}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    log_info)
      emit '{"__id": 16, "__method": "Log", "__data": {"msg": "parity info line", "levelname": "INFO", "levelno": 20, "created": 1700000000, "service_name": "ParityProbe", "service_shard": 0}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    log_warning)
      emit '{"__id": 17, "__method": "Log", "__data": {"msg": "Zoë parity warning", "levelname": "WARNING", "levelno": 30, "created": 1700000001, "service_name": "ParityProbe", "service_shard": 0, "operation": "rpc parity"}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    log_warning_exc)
      emit '{"__id": 18, "__method": "Log", "__data": {"msg": "parity exception", "levelname": "WARNING", "levelno": 30, "created": 1700000002, "exc_text": "Traceback (most recent call last):\n  File \"x.py\", line 1"}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    last_messages)
      emit '{"__id": 19, "__method": "last_messages", "__data": {}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    quit)
      emit '{"__id": 20, "__method": "quit", "__data": {"reason": "rpc parity corpus complete", "fatal": false}, "__secret": "__SECRET_TOKEN__"}' "$secret"
      ;;
    *)
      echo "capture: no payload for '$1'" >&2
      return 1
      ;;
  esac
}
