#!/usr/bin/env bash
# scripts/__admin_panel_deploy.sh — deploy the admin panel without recreating a serving colour.
#
# WHY: `make admin` used to run `compose up` over the admin profile, which recreates colour a
# while the front keeps rendering config/admin-panel-colour. A new build then sat healthy on a
# colour nothing dialled, and the front served the previous build — the 42501 on Add Admin on
# 2026-11-26 came from exactly that. One colour serving means swap; no colour serving means start.
#
# COMPOSE_CMD, COMPOSE_FLAGS and ADMIN_UP_PROFILES are passed by the Makefile so this script
# never owns a second copy of the compose file list.
set -eu

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "$REPO_ROOT"

# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
. "${SCRIPT_DIR}/__admin_panel_target.sh"

COMPOSE_CMD="${COMPOSE_CMD:-docker compose}"
COMPOSE_FLAGS="${COMPOSE_FLAGS:-}"
ADMIN_UP_PROFILES="${ADMIN_UP_PROFILES:---profile core --profile admin}"

MODE="img"
TIMEOUT="${ADMIN_SWAP_TIMEOUT:-180}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="${2:?--mode needs img or src}"; shift 2 ;;
    --timeout) TIMEOUT="${2:?--timeout needs a value}"; shift 2 ;;
    *) log_die "unknown argument: $1" 1 ;;
  esac
done

case "$MODE" in
  img | src) ;;
  *) log_die "--mode must be img or src (got '$MODE')" 1 ;;
esac

UP_ARGS="--no-build"
[[ "$MODE" == "src" ]] && UP_ARGS="--build"

_compose() {
  # COMPOSE_FLAGS carries one "-f <file>" pair per file and must word-split.
  # shellcheck disable=SC2086
  $COMPOSE_CMD $COMPOSE_FLAGS $ADMIN_UP_PROFILES "$@"
}

_panel_services() {
  printf '%s\n' "$(admin_panel_service a)" "$(admin_panel_service b)"
}

_panel_running() {
  local colour container
  for colour in a b; do
    container="$(admin_panel_container "$colour")" || continue
    [[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)" == "true" ]] \
      && return 0
  done
  return 1
}

# Every admin-profile service except the two panel colours: the rest of the profile must still
# deploy, and the colour that is serving must not be recreated under the front.
_other_services() {
  local svc panel
  while IFS= read -r svc; do
    [[ -n "$svc" ]] || continue
    for panel in $(_panel_services); do
      [[ "$svc" == "$panel" ]] && continue 2
    done
    printf '%s ' "$svc"
  done < <(_compose config --services)
}

_pull() {
  _compose pull || true
}

_start_first_colour() {
  log_info "no admin-panel colour is running — starting colour a"
  # shellcheck disable=SC2086
  _compose up -d $UP_ARGS --wait --wait-timeout "$TIMEOUT" "$(admin_panel_service a)"
  printf 'a\n' > "${REPO_ROOT}/${ADMIN_PANEL_STATE_FILE}"
  bash "${SCRIPT_DIR}/__domain_proxy_reload.sh" --strict \
    || log_die "colour a started but the front could not be pointed at it — run: bash scripts/__domain_proxy_reload.sh" 1
  log_info "colour a is serving"
}

_swap_to_idle_colour() {
  log_info "an admin-panel colour is serving — swapping instead of recreating"
  bash "${SCRIPT_DIR}/__admin_panel_swap.sh" --timeout "$TIMEOUT"
}

main() {
  local others
  others="$(_other_services)"
  _pull
  if [[ -n "$others" ]]; then
    # shellcheck disable=SC2086
    _compose up -d $UP_ARGS $others \
      || log_die "the admin profile's other services failed to start" 1
  fi
  if _panel_running; then
    _swap_to_idle_colour
  else
    _start_first_colour
  fi
}

main "$@"
