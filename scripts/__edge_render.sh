#!/usr/bin/env bash
# scripts/__edge_render.sh — render the CMS route sites imported by config/proxy/Caddyfile.
set -eu
if (set -o pipefail 2>/dev/null); then
  set -o pipefail
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
OUT_DIR="${REPO_ROOT}/config/proxy/generated"
# shellcheck source=/dev/null
. "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
. "${SCRIPT_DIR}/__admin_panel_target.sh"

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

DOMAIN_NAME="${DOMAIN_NAME:-}"
ADMIN_DOMAIN="${ADMIN_DOMAIN:-}"
RANKING_DOMAIN="${RANKING_DOMAIN:-}"
OJ_DOMAIN="${OJ_DOMAIN:-}"
CONTEST_UPSTREAM="${CONTEST_UPSTREAM:-cms-contest-web-server}"
CONTEST_LISTEN_PORT="${CONTEST_LISTEN_PORT:-8888}"
ADMIN_NEXT_LISTEN_PORT="${ADMIN_NEXT_LISTEN_PORT:-3000}"
ADMIN_CLASSIC_UPSTREAM="${ADMIN_CLASSIC_UPSTREAM:-cms-admin-web-server}"
ADMIN_LISTEN_PORT="${ADMIN_LISTEN_PORT:-8889}"
RANKING_UPSTREAM="${RANKING_UPSTREAM:-cms-ranking-web-server}"
RANKING_LISTEN_PORT="${RANKING_LISTEN_PORT:-8890}"
OJ_UPSTREAM="${OJ_UPSTREAM:-host.docker.internal}"
OJ_BACKEND_PORT="${OJ_BACKEND_PORT:-9000}"
ADMIN_ROUTE_PATH="${ADMIN_ROUTE_PATH:-/admin}"
ADMIN_PRIMARY_ROUTE_ENABLED="${ADMIN_PRIMARY_ROUTE_ENABLED:-0}"
ADMIN_CLASSIC_ROUTE_PATH="${ADMIN_CLASSIC_ROUTE_PATH:-/classic}"
PRIMARY_CLASSIC_ROUTE_PATH="${PRIMARY_CLASSIC_ROUTE_PATH:-}"
RANKING_ROUTE_PATH="${RANKING_ROUTE_PATH:-/ranking}"
OJ_ROUTE_PATH="${OJ_ROUTE_PATH:-}"
PROXY_MAX_BODY_SIZE="${PROXY_MAX_BODY_SIZE:-100M}"
HSTS_MAX_AGE="${HSTS_MAX_AGE:-31536000}"
HSTS_PRELOADED="${HSTS_PRELOADED:-0}"
UPSTREAM_TRUSTED_PROXIES="${UPSTREAM_TRUSTED_PROXIES:-}"

# Normalises a path to an empty or /-rooted no-trailing-slash form.
edge_path() {
  local value="$1" name="$2"
  [[ -z "$value" ]] && return 0
  [[ "$value" == /* ]] || log_die "${name}='${value}' must start with '/'" 1
  [[ "$value" != *'//'* ]] || log_die "${name}='${value}' has an empty path segment" 1
  value="${value%/}"
  printf '%s' "${value:-/}"
}

# Converts the nginx size spelling config.toml documents into bytes for request_body.
edge_size_bytes() {
  local raw="$1" digits unit number
  digits="$(printf '%s' "$raw" | tr -d '[:space:]' | tr '[:lower:]' '[:upper:]')"
  unit="${digits##*[0-9]}"
  number="${digits%"$unit"}"
  [[ "$number" =~ ^[0-9]+$ ]] || log_die "PROXY_MAX_BODY_SIZE='${raw}' is not a size" 1
  case "$unit" in
    "") printf '%s' "$number" ;;
    K) printf '%s' "$((number * 1024))" ;;
    M) printf '%s' "$((number * 1048576))" ;;
    G) printf '%s' "$((number * 1073741824))" ;;
    *) log_die "PROXY_MAX_BODY_SIZE='${raw}' is not a size (use K/M/G or bytes)" 1 ;;
  esac
}

edge_cidrs() {
  local list="$1" token
  list="$(printf '%s' "$list" | tr ',' ' ')"
  for token in $list; do
    [[ "$token" =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]] \
      || log_die "UPSTREAM_TRUSTED_PROXIES entry '${token}' is not an IP or CIDR" 1
    printf '%s ' "$token"
  done
}

edge_render_global() {
  local trusted
  trusted="$(edge_cidrs "$UPSTREAM_TRUSTED_PROXIES")"
  : > "${OUT_DIR}/global.caddy"
  if [[ -n "$trusted" ]]; then
    {
      printf 'servers {\n'
      printf '    trusted_proxies static %s\n' "${trusted% }"
      printf '}\n'
    } > "${OUT_DIR}/global.caddy"
  else
    printf '# Direct edge: X-Forwarded-For is overwritten with {remote_host}.\n' > "${OUT_DIR}/global.caddy"
  fi
}

edge_rate_limit() {
  local indent="$1" zone="$2" key="$3" match_regex="${4:-}"
  printf '%srate_limit {\n' "$indent"
  printf '%s    zone %s {\n' "$indent" "$zone"
  if [[ -n "$match_regex" ]]; then
    printf '%s        match {\n' "$indent"
    printf '%s            path_regexp %s\n' "$indent" "$match_regex"
    printf '%s        }\n' "$indent"
  fi
  printf '%s        key %s\n' "$indent" "$key"
  printf '%s        window 1s\n' "$indent"
  printf '%s        events 10\n' "$indent"
  printf '%s    }\n' "$indent"
  printf '%s}\n' "$indent"
}

edge_forward_headers() {
  local indent="$1"
  printf '%sreverse_proxy %s {\n' "$indent" "$2"
  printf '%s    import cms_forward_headers\n' "$indent"
  printf '%s    import %s\n' "$indent" "$EDGE_XFF_SNIPPET"
  printf '%s}\n' "$indent"
}

edge_request_body() {
  local indent="$1"
  printf '%srequest_body {\n' "$indent"
  printf '%s    max_size %s\n' "$indent" "$EDGE_MAX_BODY_BYTES"
  printf '%s}\n' "$indent"
}

# Emits a reverse_proxy route; matcher is empty for the fallback route.
edge_route() {
  local indent="$1" matcher="$2" upstream="$3" strip="${4:-}" appsec="${5:-yes}" zone="${6:-}"
  if [[ -n "$matcher" ]]; then
    printf '%sroute %s {\n' "$indent" "$matcher"
  else
    printf '%sroute {\n' "$indent"
  fi
  printf '%s    crowdsec\n' "$indent"
  [[ "$appsec" == "yes" ]] && printf '%s    appsec\n' "$indent"
  [[ -n "$zone" ]] && edge_rate_limit "${indent}    " "$zone" "$EDGE_CLIENT_KEY"
  edge_request_body "${indent}    "
  [[ -z "$strip" ]] || printf '%s    uri strip_prefix %s\n' "$indent" "$strip"
  edge_forward_headers "${indent}    " "$upstream"
  printf '%s}\n' "$indent"
}

edge_upload_route() {
  local indent="$1" matcher="$2" upstream="$3" strip="${4:-}"
  [[ -n "$matcher" ]] || return 0
  printf '%sroute %s {\n' "$indent" "$matcher"
  printf '%s    crowdsec\n' "$indent"
  edge_rate_limit "${indent}    " upload "$EDGE_CLIENT_KEY"
  edge_request_body "${indent}    "
  [[ -z "$strip" ]] || printf '%s    uri strip_prefix %s\n' "$indent" "$strip"
  edge_forward_headers "${indent}    " "$upstream"
  printf '%s}\n' "$indent"
}

# Regex alternation for one upload prefix and the contest/classic upload endpoints.
edge_upload_regex() {
  local prefix="$1"
  if [[ -n "$prefix" && "$prefix" != "/" ]]; then
    printf '^%s/api/(testcases|statements|attachments)(/|$)' "$prefix"
  else
    printf '^/api/(testcases|statements|attachments)(/|$)'
  fi
}

edge_contest_upload_regex() {
  local prefix="$1"
  if [[ -n "$prefix" && "$prefix" != "/" ]]; then
    printf '^%s/tasks/[^/]+/(submit|test)$|^%s/api/[^/]+/submit$' "$prefix" "$prefix"
  else
    printf '^/tasks/[^/]+/(submit|test)$|^/api/[^/]+/submit$'
  fi
}

edge_classic_upload_regex() {
  local prefix="$1"
  printf '^%s/(task/[^/]+/(statements|attachments)/add|dataset/[^/]+/testcases/add(_multiple)?)$' "$prefix"
}

edge_headers() {
  local indent="$1"
  printf '%simport cms_tls\n' "$indent"
  printf '%simport cms_headers\n' "$indent"
  [[ "$HSTS_PRELOADED" == "1" ]] && \
    printf '%sheader Strict-Transport-Security "max-age=%s; includeSubDomains; preload"\n' "$indent" "$HSTS_MAX_AGE"
  printf '%simport cms_log\n' "$indent"
}

edge_http_site() {
  local host="$1"
  printf 'http://%s {\n' "$host"
  printf '    import cms_headers\n'
  printf '    route /.well-known/acme-challenge/* {\n'
  printf '        root * /var/www/certbot\n'
  printf '        file_server\n'
  printf '    }\n'
  printf '    redir https://%s{uri} 308\n' "$host"
  printf '}\n\n'
}

edge_primary_site() {
  local indent="    " host="$DOMAIN_NAME" contest ranking panel
  contest="${CONTEST_UPSTREAM}:${CONTEST_LISTEN_PORT}"
  ranking="${RANKING_UPSTREAM}:${RANKING_LISTEN_PORT}"
  panel="${EDGE_ADMIN_CONTAINER}:${ADMIN_NEXT_LISTEN_PORT}"
  printf 'https://%s {\n' "$host"
  edge_headers "$indent"
  printf '%sroute /csp-report {\n%s    respond 204\n%s}\n' "$indent" "$indent" "$indent"
  printf '%s@contest_uploads path_regexp contest_uploads %s\n' "$indent" "$(edge_contest_upload_regex "${CONTEST_ROUTE_PATH:-/}")"
  edge_upload_route "$indent" "@contest_uploads" "$contest"
  if [[ -n "$RANKING_ROUTE_PATH" && "$RANKING_ROUTE_PATH" != "/" ]]; then
    edge_route "$indent" "${RANKING_ROUTE_PATH}*" "$ranking" "$RANKING_ROUTE_PATH" yes ranking_auth
  fi
  if [[ -n "$ADMIN_ROUTE_PATH" && "$ADMIN_ROUTE_PATH" != "/" && "$ADMIN_PRIMARY_ROUTE_ENABLED" == "1" ]]; then
    printf '%s@admin_uploads path_regexp admin_uploads %s\n' "$indent" "$(edge_upload_regex "$ADMIN_ROUTE_PATH")"
    edge_upload_route "$indent" "@admin_uploads" "$panel" "$ADMIN_ROUTE_PATH"
    edge_route "$indent" "${ADMIN_ROUTE_PATH}*" "$panel" "$ADMIN_ROUTE_PATH" yes admin_login
  fi
  if [[ -n "$PRIMARY_CLASSIC_ROUTE_PATH" && "$PRIMARY_CLASSIC_ROUTE_PATH" != "/" ]]; then
    local classic="${ADMIN_CLASSIC_UPSTREAM}:${ADMIN_LISTEN_PORT}"
    printf '%s@primary_classic_uploads path_regexp primary_classic_uploads %s\n' "$indent" "$(edge_classic_upload_regex "$PRIMARY_CLASSIC_ROUTE_PATH")"
    edge_upload_route "$indent" "@primary_classic_uploads" "$classic" "$PRIMARY_CLASSIC_ROUTE_PATH"
    edge_route "$indent" "${PRIMARY_CLASSIC_ROUTE_PATH}*" "$classic" "$PRIMARY_CLASSIC_ROUTE_PATH" yes
  fi
  if [[ -n "$OJ_ROUTE_PATH" && "$OJ_ROUTE_PATH" != "/" ]]; then
    local oj="${OJ_UPSTREAM}:${OJ_BACKEND_PORT}"
    edge_route "$indent" "${OJ_ROUTE_PATH}*" "$oj" "$OJ_ROUTE_PATH" yes
  fi
  printf '%sroute /login {\n' "$indent"
  printf '%s    crowdsec\n%s    appsec\n' "$indent" "$indent"
  edge_rate_limit "${indent}    " login "$EDGE_CLIENT_KEY"
  edge_request_body "${indent}    "
  edge_forward_headers "${indent}    " "$contest"
  printf '%s}\n' "$indent"
  edge_route "$indent" "" "$contest" "" yes
  printf '}\n\n'
}

edge_admin_site() {
  local indent="    " host="$ADMIN_DOMAIN" panel classic="${ADMIN_CLASSIC_UPSTREAM}:${ADMIN_LISTEN_PORT}"
  panel="${EDGE_ADMIN_CONTAINER}:${ADMIN_NEXT_LISTEN_PORT}"
  printf 'https://%s {\n' "$host"
  edge_headers "$indent"
  printf '%s@admin_uploads path_regexp admin_uploads %s\n' "$indent" "$(edge_upload_regex "")"
  edge_upload_route "$indent" "@admin_uploads" "$panel"
  if [[ -n "$ADMIN_CLASSIC_ROUTE_PATH" && "$ADMIN_CLASSIC_ROUTE_PATH" != "/" ]]; then
    printf '%s@classic_uploads path_regexp classic_uploads %s\n' "$indent" "$(edge_classic_upload_regex "$ADMIN_CLASSIC_ROUTE_PATH")"
    edge_upload_route "$indent" "@classic_uploads" "$classic" "$ADMIN_CLASSIC_ROUTE_PATH"
    edge_route "$indent" "${ADMIN_CLASSIC_ROUTE_PATH}*" "$classic" "$ADMIN_CLASSIC_ROUTE_PATH" yes
  fi
  edge_route "$indent" "" "$panel" "" yes admin_login
  printf '}\n\n'
}

edge_ranking_site() {
  local indent="    " upstream="${RANKING_UPSTREAM}:${RANKING_LISTEN_PORT}"
  printf 'https://%s {\n' "$RANKING_DOMAIN"
  edge_headers "$indent"
  edge_route "$indent" "" "$upstream" "" yes ranking_auth
  printf '}\n\n'
}

edge_oj_site() {
  local indent="    " upstream="${OJ_UPSTREAM}:${OJ_BACKEND_PORT}"
  printf 'https://%s {\n' "$OJ_DOMAIN"
  edge_headers "$indent"
  edge_route "$indent" "" "$upstream" "" yes
  printf '}\n\n'
}

main() {
  mkdir -p "${OUT_DIR}"
  EDGE_MAX_BODY_BYTES="$(edge_size_bytes "$PROXY_MAX_BODY_SIZE")"
  EDGE_ADMIN_CONTAINER="$(admin_panel_container "$(admin_panel_colour_resolve "$REPO_ROOT")")"
  if [[ -n "$(edge_cidrs "$UPSTREAM_TRUSTED_PROXIES")" ]]; then
    EDGE_XFF_SNIPPET="cms_proxy_trusted"
    EDGE_CLIENT_KEY="{client_ip}"
  else
    EDGE_XFF_SNIPPET="cms_proxy_direct"
    EDGE_CLIENT_KEY="{remote_host}"
  fi
  CONTEST_ROUTE_PATH="$(edge_path "${CONTEST_ROUTE_PATH:-}" CONTEST_ROUTE_PATH)"
  ADMIN_ROUTE_PATH="$(edge_path "$ADMIN_ROUTE_PATH" ADMIN_ROUTE_PATH)"
  ADMIN_CLASSIC_ROUTE_PATH="$(edge_path "$ADMIN_CLASSIC_ROUTE_PATH" ADMIN_CLASSIC_ROUTE_PATH)"
  PRIMARY_CLASSIC_ROUTE_PATH="$(edge_path "$PRIMARY_CLASSIC_ROUTE_PATH" PRIMARY_CLASSIC_ROUTE_PATH)"
  RANKING_ROUTE_PATH="$(edge_path "$RANKING_ROUTE_PATH" RANKING_ROUTE_PATH)"
  OJ_ROUTE_PATH="$(edge_path "$OJ_ROUTE_PATH" OJ_ROUTE_PATH)"
  edge_render_global
  {
    [[ -n "$DOMAIN_NAME" ]] && { edge_primary_site; edge_http_site "$DOMAIN_NAME"; }
    [[ -n "$ADMIN_DOMAIN" ]] && { edge_admin_site; edge_http_site "$ADMIN_DOMAIN"; }
    [[ -n "$RANKING_DOMAIN" ]] && { edge_ranking_site; edge_http_site "$RANKING_DOMAIN"; }
    [[ -n "$OJ_DOMAIN" ]] && { edge_oj_site; edge_http_site "$OJ_DOMAIN"; }
  } > "${OUT_DIR}/sites.caddy"
  log_info "edge routes rendered: ${OUT_DIR}/sites.caddy"
}

main "$@"
