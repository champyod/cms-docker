#!/usr/bin/env bash
# scripts/__edge.sh — start, render or describe the default Caddy edge stack.
set -eu
if (set -o pipefail 2>/dev/null); then
  set -o pipefail
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=/dev/null
. "${SCRIPT_DIR}/__lib/common.sh"

# Loads .env defaults without overriding variables the caller already exported.
edge_env_defaults() {
  local line key raw value
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ -z "${line//[[:space:]]/}" || "$line" == \#* || "$line" != *"="* ]] && continue
    key="${line%%=*}"
    raw="${line#*=}"
    [[ "$key" =~ ^[A-Z_][A-Z0-9_]*$ ]] || continue
    [[ -n "${!key+x}" ]] && continue
    eval "value=$raw"
    printf -v "$key" '%s' "$value"
    export "${key?}"
  done < "${REPO_ROOT}/.env"
}

if [[ -f "${REPO_ROOT}/.env" ]]; then
  edge_env_defaults
fi

PROXY_MODE="${PROXY_MODE:-caddy}"
CONTEST_PORT="${CONTEST_PORT_EXTERNAL:-8888}"
ADMIN_NEXT_PORT="${ADMIN_NEXT_PORT_EXTERNAL:-8891}"
CLASSIC_ADMIN_PORT="${ADMIN_PORT_EXTERNAL:-8889}"
RANKING_PORT="${RANKING_PORT_EXTERNAL:-8890}"

edge_mode() {
  case "$PROXY_MODE" in
    caddy | external) printf '%s' "$PROXY_MODE" ;;
    *) log_die "PROXY_MODE='${PROXY_MODE}' is not caddy or external" 1 ;;
  esac
}

edge_contract() {
  cat <<EOF
External-proxy header contract (PROXY_MODE=external):
  Host: <original host>
  X-Forwarded-For: <client IP>
  X-Forwarded-Proto: <http|https>
  X-CMS-Trusted-Proxy: <FORWARDED_TRUST_MARKER>
Loopback upstreams:
  contest  http://127.0.0.1:${CONTEST_PORT}
  admin    http://127.0.0.1:${ADMIN_NEXT_PORT}
  classic  http://127.0.0.1:${CLASSIC_ADMIN_PORT}
  ranking  http://127.0.0.1:${RANKING_PORT}
EOF
}

edge_compose() {
  local args=(-f "${REPO_ROOT}/docker-compose.yml")
  [[ -f "${REPO_ROOT}/docker-compose.override.yml" ]] && args+=(-f "${REPO_ROOT}/docker-compose.override.yml")
  [[ -f "${REPO_ROOT}/docker-compose.expose.yml" ]] && args+=(-f "${REPO_ROOT}/docker-compose.expose.yml")
  args+=(-f "${REPO_ROOT}/docker-compose.edge.yml")
  COMPOSE_CMD="${COMPOSE_CMD:-docker compose}"
  # shellcheck disable=SC2086
  $COMPOSE_CMD "${args[@]}" "$@"
}

edge_require_docker() {
  command -v docker >/dev/null 2>&1 || log_die "docker is not on PATH" 1
  docker info >/dev/null 2>&1 || log_die "docker daemon is unreachable" 1
}

edge_up() {
  local mode
  mode="$(edge_mode)"
  if [[ "$mode" == "external" ]]; then
    log_info "PROXY_MODE=external — no host 80/443 ports are bound by the edge"
    edge_contract
    return 0
  fi
  edge_require_docker
  bash "${SCRIPT_DIR}/__edge_render.sh"
  edge_compose up -d --build caddy
  log_info "Caddy edge started: TLS on :${DOMAIN_NGINX_HTTPS_PORT:-443} -> caddy:8443, HTTP on :${DOMAIN_NGINX_HTTP_PORT:-80} -> caddy:8080"
}

edge_down() {
  local verb="${1:-stop}"
  edge_require_docker
  if [[ "$verb" == "clean" ]]; then
    edge_compose down -v caddy crowdsec edge-cert-bootstrap
  else
    edge_compose stop caddy crowdsec edge-cert-bootstrap
  fi
}

edge_render() {
  bash "${SCRIPT_DIR}/__edge_render.sh"
}

main() {
  case "${1:-status}" in
    render) edge_render ;;
    up) edge_up ;;
    down) edge_down stop ;;
    clean) edge_down clean ;;
    contract) edge_contract ;;
    status)
      log_info "PROXY_MODE=$(edge_mode)"
      if [[ "$(edge_mode)" == "external" ]]; then
        edge_contract
      else
        log_info "default edge: Caddy + CrowdSec + AppSec (make edge)"
      fi
      ;;
    *) log_die "usage: __edge.sh {render|up|down|clean|contract|status}" 2 ;;
  esac
}

main "${1:-status}"
