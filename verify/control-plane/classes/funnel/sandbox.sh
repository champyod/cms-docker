#!/usr/bin/env bash
# The `funnel` class's sandbox tree: a throwaway copy of `scripts/__funnel.sh` while it still
# exists (the reference the captures are taken from before the deletion) and stubs on PATH so no
# row can reach the box's real tailscale, docker or openssl. Every stub records its argv on
# `$STUB_LOG` (`TREE/order`), which the engine compares as a row's `order`.
#
# Usage: sandbox.sh <scenario>. Prints, one `NAME=value` per line, the variables the scenario
# runs with; the tree path is on the line `TREE=<path>`.
#
# The stub `tailscale` reads the row's switches:
#   STUB_TAILSCALE_JSON      text `tailscale status --json` prints (default: none)
#   STUB_FUNNEL_FAIL_ON      the `--https=` port whose `funnel` call exits 1 (default: none fail)
#   STUB_SERVE_STATUS        text `tailscale serve status` prints (default: none)
# The stub `docker` answers `exec … cat /etc/nginx/conf.d/default.conf` from `STUB_DOCKER_CONFIG`
# (a file; empty/absent = an empty answer) and `run --rm httpd:alpine htpasswd …` from its own
# switches (`STUB_DOCKER_HTPASSWD` text, exit `STUB_DOCKER_CODE`, default 0). The stub `openssl`
# prints `$apr1$<pass>$<pass>` for `passwd -apr1 <pass>` and `STUB_OPENSSL_BLANK=1` makes it
# answer nothing (the httpd:alpine fallback).
# The row also carries `FUNNEL_PROXY_CONTAINER` from `STUB_PROXY_CONTAINER` when set.
#
# The `.env` the row reads is the scenario's: `enabled` (FUNNEL_ENABLED=true plus a custom port
# pair), `disabled` (FUNNEL_ENABLED=false), `no-env` (no `.env` file at all). The htpasswd file is
# `config/funnel.htpasswd` from `passwd-ok` (a valid `admin:` line), `passwd-invalid` (`admin` with
# no colon), `passwd-missing` (no file) or `passwd-empty` (a zero-byte file).

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "funnel sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/config" "$tree/bin" "$tree/nobin" "$tree/empty-home"
  if [[ -f "$ROOT/scripts/__funnel.sh" ]]; then cp "$ROOT/scripts/__funnel.sh" "$tree/scripts/"; fi
  if [[ -f "$ROOT/scripts/__lib/common.sh" ]]; then cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"; fi
  install_tailscale_stub
  install_docker_stub
  install_openssl_stub
  install_sudo_stub
  install_minbin
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

install_tailscale_stub() {
  stub "$tree/bin/tailscale" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'tailscale %s\n' "$*" >>"$log"
case "$*" in
  "status --json")
    [[ -z "${STUB_TAILSCALE_JSON:-}" ]] || printf '%s\n' "$STUB_TAILSCALE_JSON"
    exit 0
    ;;
  "serve status")
    [[ -z "${STUB_SERVE_STATUS:-}" ]] || printf '%s\n' "$STUB_SERVE_STATUS"
    exit 0
    ;;
  "funnel --bg --https="*)
    port="${3#--https=}"
    if [[ "$port" == "${STUB_FUNNEL_FAIL_ON:-}" ]]; then
      echo "tailscale: funnel refused for $port" >&2
      exit 1
    fi
    exit 0
    ;;
  "funnel --https="*)
    [[ "$4" == off ]] || exit 1
    exit 0
    ;;
esac
exit 1
STUB
}

install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'docker %s\n' "$*" >>"$log"
case "${1:-}" in
  exec)
    if [[ "${3:-}" == cat ]]; then
      if [[ -n "${STUB_DOCKER_CONFIG:-}" && -f "${STUB_DOCKER_CONFIG:-}" ]]; then
        cat "$STUB_DOCKER_CONFIG"
        exit 0
      fi
      exit 1
    fi
    exit 1
    ;;
  run)
    if [[ "${2:-}" == --rm && "${3:-}" == httpd:alpine && "${4:-}" == htpasswd && "${5:-}" == -nb ]]; then
      printf 'user:%s\n' "${STUB_DOCKER_HTPASSWD:-}"
      exit "${STUB_DOCKER_CODE:-0}"
    fi
    exit 1
    ;;
esac
exit 1
STUB
}

# `openssl passwd -apr1 <pass>`: a deterministic `$apr1$<pass>$<alnum pass>`; an empty answer when
# `STUB_OPENSSL_BLANK=1` (the httpd:alpine fallback row), and nothing else supported. The script
# pipes it through `2>/dev/null` so stderr is never the answer.
install_openssl_stub() {
  stub "$tree/bin/openssl" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'openssl %s\n' "$*" >>"$log"
[[ "${STUB_OPENSSL_BLANK:-0}" != 1 ]] || exit 1
case "${1:-} ${2:-}" in
  "passwd -apr1") printf '$apr1$%s$%s\n' "$3" "${3//[^a-zA-Z0-9]/}" ;;
  *) exit 1 ;;
esac
STUB
}

# `sudo tailscale …`: records the argv and refuses, so an escalation attempt is visible in the
# order log and never reaches the box's sudo.
install_sudo_stub() {
  stub "$tree/bin/sudo" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'sudo %s\n' "$*" >>"$log"
exit 1
STUB
}

# A PATH with the coreutils the script's own lines need and no `tailscale`/`docker`/`openssl` from
# the box: a row that asks what happens with no tailscale CLI runs with CMS_SANDBOX_PATH pointing
# here.
install_minbin() {
  local tool path
  for tool in bash sh awk cat chmod cut dirname env grep head id mkdir mktemp printf pwd rm sed tail tr; do
    path="$(command -v "$tool" 2>/dev/null || true)"
    [[ -n "$path" ]] || continue
    ln -sf "$path" "$tree/nobin/$tool"
  done
  cp "$tree/bin/sudo" "$tree/nobin/sudo"
}

write_env() { # write_env <enabled|disabled|absent>
  case "$1" in
    enabled)
      printf 'FUNNEL_ENABLED=true\nFUNNEL_PUBLIC_ADMIN_PORT=8443\nFUNNEL_PANEL_LISTEN=8892\nFUNNEL_PUBLIC_RANKING_PORT=10000\nFUNNEL_RANKING_LISTEN=8893\n' >"$tree/.env"
      ;;
    disabled) printf 'FUNNEL_ENABLED=false\n' >"$tree/.env" ;;
    absent) rm -f "$tree/.env" ;;
  esac
}

write_htpasswd() { # write_htpasswd <ok|invalid|missing|empty>
  case "$1" in
    ok) printf 'admin:apr1-fixture-hash\n' >"$tree/config/funnel.htpasswd" ;;
    invalid) printf 'admin\n' >"$tree/config/funnel.htpasswd" ;;
    empty) : >"$tree/config/funnel.htpasswd" ;;
    missing) rm -f "$tree/config/funnel.htpasswd" ;;
  esac
}

write_config() { # write_config <good|bad|nofunnel|absent>
  case "$1" in
    good)
      cat >"$tree/rendered-good.conf" <<'CONF'
server {
    listen 8892;
    server_name _;
    set_real_ip_from 127.0.0.1;
    real_ip_header X-Forwarded-For;
    real_ip_recursive on;
}
server {
    listen 8893;
    server_name _;
    set_real_ip_from 127.0.0.1;
    real_ip_header X-Forwarded-For;
}
CONF
      ;;
    bad)
      cat >"$tree/rendered-bad.conf" <<'CONF'
server {
    listen 8892;
    server_name _;
}
server {
    listen 8893;
    server_name _;
    real_ip_header X-Forwarded-For;
}
CONF
      ;;
    nofunnel)
      cat >"$tree/rendered-nofunnel.conf" <<'CONF'
server {
    listen 8888;
    server_name _;
}
CONF
      ;;
    absent) rm -f "$tree/rendered-"*.conf ;;
  esac
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  local tailscale_json="" serve_status="" fail_on="" proxy="" openssl_blank=0
  local docker_config="" docker_htpasswd="fixtureHash" docker_code=0
  case "$scenario" in
    status-pass)
      write_env enabled; write_htpasswd ok; write_config good
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      docker_config="$tree/rendered-good.conf"
      ;;
    status-warn)
      write_env enabled; write_htpasswd ok; write_config bad
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      docker_config="$tree/rendered-bad.conf"
      ;;
    status-not-rendered)
      write_env enabled; write_htpasswd ok; write_config nofunnel
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      docker_config="$tree/rendered-nofunnel.conf"
      ;;
    status-unknown)
      write_env enabled; write_htpasswd ok; write_config absent
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      proxy="custom-proxy"
      ;;
    status-no-htpasswd)
      write_env enabled; write_htpasswd missing; write_config good
      docker_config="$tree/rendered-good.conf"
      ;;
    status-invalid-htpasswd)
      write_env enabled; write_htpasswd invalid; write_config good
      docker_config="$tree/rendered-good.conf"
      ;;
    setup-dotted)
      write_env enabled; write_htpasswd ok
      tailscale_json='{"Self":{"DNSName":".node.tailnet.ts.net"}}'
      ;;
    setup-ok)
      write_env enabled; write_htpasswd ok
      tailscale_json='{"Self":{"DNSName":"node.tailnet.ts.net."},"Peer":{"DNSName":"other.tailnet.ts.net."}}'
      ;;
    setup-no-fqdn)
      write_env enabled; write_htpasswd ok
      tailscale_json='{"Self":{"DNSName":"..."}}'
      ;;
    setup-fail-first)
      write_env enabled; write_htpasswd ok
      tailscale_json='{"Self":{"DNSName":"node.tailnet.ts.net."}}'
      fail_on=8443
      ;;
    setup-no-tailscale)
      write_env enabled; write_htpasswd ok
      ;;
    setup-disabled)
      write_env disabled; write_htpasswd ok
      ;;
    setup-no-env)
      write_env absent; write_htpasswd ok
      ;;
    setup-no-htpasswd)
      write_env enabled; write_htpasswd missing
      ;;
    setup-invalid-htpasswd)
      write_env enabled; write_htpasswd invalid
      ;;
    setup-empty-htpasswd)
      write_env enabled; write_htpasswd empty
      ;;
    remove-ok)
      write_env enabled
      ;;
    passwd-ok)
      write_env enabled; write_htpasswd missing
      ;;
    passwd-openssl-blank)
      write_env enabled; write_htpasswd missing
      openssl_blank=1
      docker_htpasswd='fallbackHash'
      ;;
    passwd-fallback-code7)
      write_env enabled; write_htpasswd missing
      openssl_blank=1
      docker_code=7
      ;;
    passwd-short)
      write_env enabled; write_htpasswd missing
      ;;
    passwd-colon)
      write_env enabled; write_htpasswd missing
      ;;
    passwd-no-user)
      write_env enabled; write_htpasswd missing
      ;;
    unknown-verb)
      write_env enabled; write_htpasswd missing
      ;;
    no-tailscale)
      write_env enabled; write_htpasswd ok
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  if [[ "$scenario" == "no-tailscale" || "$scenario" == "setup-no-tailscale" ]]; then
    rm -f "$tree/bin/tailscale" "$tree/nobin/tailscale"
  fi
  print_env
  [[ -z "$tailscale_json" ]] || printf 'STUB_TAILSCALE_JSON=%s\n' "$tailscale_json"
  [[ -z "$serve_status" ]] || printf 'STUB_SERVE_STATUS=%s\n' "$serve_status"
  [[ -z "$fail_on" ]] || printf 'STUB_FUNNEL_FAIL_ON=%s\n' "$fail_on"
  [[ -z "$proxy" ]] || printf 'STUB_PROXY_CONTAINER=%s\n' "$proxy"
  printf 'STUB_OPENSSL_BLANK=%s\n' "$openssl_blank"
  [[ -z "$docker_config" ]] || printf 'STUB_DOCKER_CONFIG=%s\n' "$docker_config"
  printf 'STUB_DOCKER_HTPASSWD=%s\n' "$docker_htpasswd"
  printf 'STUB_DOCKER_CODE=%s\n' "$docker_code"
  # The `setup-no-tailscale` row runs on the coreutils-only `nobin` with no tailscale stub at all,
  # so `command -v tailscale` finds nothing on the row's PATH (the box's own tailscale is never a
  # candidate either).
  if [[ "$scenario" == "no-tailscale" || "$scenario" == "setup-no-tailscale" ]]; then
    printf 'CMS_SANDBOX_PATH=%s\n' "$tree/nobin"
  fi
  return 0
}

main "$@"
