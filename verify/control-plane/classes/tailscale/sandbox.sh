#!/usr/bin/env bash
# The `tailscale` class's sandbox tree: a throwaway copy of `scripts/__tailscale_serve.sh` while it
# still exists (the reference the captures are taken from before the deletion), the `common.sh`
# it sources, and stubs on PATH so no row can reach the box's real tailscale, sudo, make or `./cms`.
# Every stub appends its argv (for `./cms` and `make`: their own name plus their argv) to `$STUB_LOG`
# (`TREE/order`), which the engine compares as a row's `order`.
#
# Usage: sandbox.sh <scenario>. Prints, one `NAME=value` per line, the variables the scenario runs
# with; the tree path is on the line `TREE=<path>`.
#
# The stub `tailscale` reads the row's switches:
#   STUB_TAILSCALE_JSON      text `tailscale status --json` prints (default: none)
#   STUB_TAILSCALE_STATUS    exit code of the plain `tailscale status` probe (default 0 = connected)
#   STUB_SERVE_STATUS        text `tailscale serve status` prints (default: none)
#   STUB_SERVE_STATUS_CODE   exit code of `tailscale serve status` (default 0)
#   STUB_TAILSCALE_FAIL_ON   the `--https=` port whose `serve --bg` call exits 1 (default: none fail)
# The stub `sudo`: `sudo tailscale …` records `sudo tailscale …` on the order log and exits
# `STUB_SUDO_TAILSCALE_CODE` (default 1: the escalation is tried and refused, never executes).
# The stub `./cms` logs `cms config sync --no-secrets` and exits `STUB_CMS_SYNC_CODE` (default 0);
# the stub `make` logs `make -s admin [DEPLOYMENT_TYPE_OVERRIDE=img]` and exits
# `STUB_MAKE_OVERRIDE_CODE` when `DEPLOYMENT_TYPE_OVERRIDE=img` is set (`STUB_MAKE_PLAIN_CODE`
# otherwise, default 0).
#
# The `.env` the row reads is the scenario's: `ports` (TS_HTTPS_* and the three *_PORT_EXTERNAL
# keys set to non-default values), `defaults` (no `.env` file at all), `partial` (the ranking
# backend port empty). `config.toml`: `loopback` (all three bind keys `127.0.0.1`), `other` (two
# `0.0.0.0`, one loopback — the rewrite path), `missing-key` (RANKING_BIND_IP absent), `no-config`
# (no config.toml file).

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "tailscale sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin" "$tree/nobin"
  if [[ -f "$ROOT/scripts/__tailscale_serve.sh" ]]; then cp "$ROOT/scripts/__tailscale_serve.sh" "$tree/scripts/"; fi
  if [[ -f "$ROOT/scripts/__lib/common.sh" ]]; then cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"; fi
  install_tailscale_stub
  install_sudo_stub
  install_cms_stub
  install_make_stub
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
  "status")
    exit "${STUB_TAILSCALE_STATUS:-0}"
    ;;
  "status --json")
    [[ -z "${STUB_TAILSCALE_JSON:-}" ]] || printf '%s\n' "$STUB_TAILSCALE_JSON"
    exit 0
    ;;
  "serve status")
    [[ -z "${STUB_SERVE_STATUS:-}" ]] || printf '%s\n' "$STUB_SERVE_STATUS"
    exit "${STUB_SERVE_STATUS_CODE:-0}"
    ;;
  "serve --bg --https="*)
    port="${3#--https=}"
    if [[ "$port" == "${STUB_TAILSCALE_FAIL_ON:-}" ]]; then
      echo "tailscale: serve refused for $port" >&2
      exit 1
    fi
    exit 0
    ;;
  "serve --https="*)
    [[ "$3" == off ]] || exit 1
    exit 0
    ;;
esac
exit 1
STUB
}

# `sudo tailscale …`: records the argv and exits `STUB_SUDO_TAILSCALE_CODE` (default 1: refused), so
# an escalation attempt is visible in the order log and never reaches the box's sudo.
install_sudo_stub() {
  stub "$tree/bin/sudo" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'sudo %s\n' "$*" >>"$log"
if [[ "${1:-}" == tailscale && -z "${STUB_SUDO_TAILSCALE_CODE:-}" ]]; then
  exit 1
fi
if [[ "${1:-}" == tailscale ]]; then
  exit "${STUB_SUDO_TAILSCALE_CODE}"
fi
exit 1
STUB
}

# `./cms config sync --no-secrets`: the rewrite path's own follow-up call; it logs the argv and
# exits `STUB_CMS_SYNC_CODE` (default 0).
install_cms_stub() {
  cat >"$tree/cms" <<'STUB'
#!/usr/bin/env bash
log="${STUB_LOG:-/dev/null}"
printf 'cms %s\n' "$*" >>"$log"
exit "${STUB_CMS_SYNC_CODE:-0}"
STUB
  chmod +x "$tree/cms"
}

# `make -s admin`: logs the argv and whether DEPLOYMENT_TYPE_OVERRIDE=img was in the environment;
# the override run fails on `STUB_MAKE_OVERRIDE_CODE`, the plain retry on `STUB_MAKE_PLAIN_CODE`.
install_make_stub() {
  stub "$tree/bin/make" <<'STUB'
log="${STUB_LOG:-/dev/null}"
if [[ -n "${DEPLOYMENT_TYPE_OVERRIDE:-}" ]]; then
  printf 'make %s [DEPLOYMENT_TYPE_OVERRIDE=%s]\n' "$*" "$DEPLOYMENT_TYPE_OVERRIDE" >>"$log"
  exit "${STUB_MAKE_OVERRIDE_CODE:-0}"
fi
printf 'make %s\n' "$*" >>"$log"
exit "${STUB_MAKE_PLAIN_CODE:-0}"
STUB
}

# A PATH with the coreutils the script's own lines need and no tailscale from the box: a row that
# asks what happens with no tailscale CLI runs with CMS_SANDBOX_PATH pointing here.
install_minbin() {
  local tool path
  for tool in bash sh awk cat chmod cut dirname env grep head mkdir mktemp printf pwd rm sed tail tr; do
    path="$(command -v "$tool" 2>/dev/null || true)"
    [[ -n "$path" ]] || continue
    ln -sf "$path" "$tree/nobin/$tool"
  done
}

write_env() { # write_env <ports|defaults|partial>
  case "$1" in
    ports)
      printf 'TS_HTTPS_PANEL=9443\nTS_HTTPS_CLASSIC=9444\nTS_HTTPS_RANKING=9445\nADMIN_NEXT_PORT_EXTERNAL=9901\nADMIN_PORT_EXTERNAL=9902\nRANKING_PORT_EXTERNAL=9903\n' >"$tree/.env"
      ;;
    partial)
      printf 'TS_HTTPS_PANEL=9443\nADMIN_NEXT_PORT_EXTERNAL=9901\nADMIN_PORT_EXTERNAL=9902\nRANKING_PORT_EXTERNAL=\n' >"$tree/.env"
      ;;
    defaults) rm -f "$tree/.env" ;;
  esac
}

write_config() { # write_config <loopback|other|missing-key|no-config>
  case "$1" in
    loopback)
      cat >"$tree/config.toml" <<'CONF'
# fixture config
ADMIN_BIND_IP = "127.0.0.1"       # csv; classic admin
ADMIN_NEXT_BIND_IP = "127.0.0.1"  # csv; next panel
RANKING_BIND_IP = "127.0.0.1"     # csv; ranking
ADMIN_PORT_EXTERNAL = 8889
CONF
      ;;
    other)
      cat >"$tree/config.toml" <<'CONF'
# fixture config
ADMIN_BIND_IP = "0.0.0.0"       # csv; classic admin
ADMIN_PORT_EXTERNAL = 8889
ADMIN_NEXT_BIND_IP = "127.0.0.1"  # csv; next panel
RANKING_BIND_IP = "0.0.0.0"     # csv; ranking
RANKING_PORT_EXTERNAL = 8890
CONF
      ;;
    missing-key)
      cat >"$tree/config.toml" <<'CONF'
ADMIN_BIND_IP = "0.0.0.0"       # csv; classic admin
ADMIN_NEXT_BIND_IP = "127.0.0.1"  # csv; next panel
CONF
      ;;
    no-config) rm -f "$tree/config.toml" ;;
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
  local tailscale_json="" tailscale_status=0 serve_status="" serve_status_code=0 fail_on=""
  local cms_sync_code=0 make_override_code=0 make_plain_code=0 sudo_code="" dry_run=""
  case "$scenario" in
    setup-ok)
      write_env ports; write_config loopback
      tailscale_json='{"Self":{"DNSName":"node.tailnet.ts.net."}}'
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      ;;
    setup-dry-run)
      write_env ports; write_config loopback
      tailscale_json='{"Self":{"DNSName":"node.tailnet.ts.net."}}'
      dry_run=1
      ;;
    setup-partial)
      write_env partial; write_config loopback
      tailscale_json='{"Self":{"DNSName":"node.tailnet.ts.net."}}'
      ;;
    setup-defaults)
      write_env defaults; write_config loopback
      ;;
    setup-dotted)
      write_env ports; write_config loopback
      tailscale_json='{"Self":{"DNSName":".node.tailnet.ts.net"}}'
      ;;
    setup-no-fqdn)
      write_env ports; write_config loopback
      tailscale_json='{"Self":{"DNSName":"..."}}'
      ;;
    setup-daemon-down)
      write_env ports; write_config loopback
      tailscale_status=1
      ;;
    setup-fail-classic)
      write_env ports; write_config loopback
      fail_on=9444
      ;;
    setup-escalate)
      write_env ports; write_config loopback
      fail_on=9444
      sudo_code=0
      ;;
    hide-loopback)
      write_env ports; write_config loopback
      ;;
    hide-rewrite)
      write_env ports; write_config other
      ;;
    hide-sync-fails)
      write_env ports; write_config other
      cms_sync_code=3
      ;;
    hide-missing-key)
      write_env ports; write_config missing-key
      ;;
    hide-no-config)
      write_env ports; write_config no-config
      ;;
    hide-redeploy)
      write_env ports; write_config other
      ;;
    hide-redeploy-retry)
      write_env ports; write_config other
      make_override_code=4
      ;;
    hide-redeploy-both-fail)
      write_env ports; write_config other
      make_override_code=4
      make_plain_code=6
      ;;
    remove-ok)
      write_env ports; write_config loopback
      ;;
    remove-dry-run)
      write_env ports; write_config loopback
      dry_run=1
      ;;
    remove-defaults)
      write_env defaults; write_config loopback
      ;;
    status-ok)
      write_env ports; write_config loopback
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      ;;
    status-partial)
      write_env partial; write_config loopback
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      ;;
    status-defaults)
      write_env defaults; write_config loopback
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      ;;
    status-fail)
      write_env ports; write_config loopback
      serve_status_code=1
      ;;
    status-escalate)
      write_env ports; write_config loopback
      sudo_code=0
      serve_status="https://node.tailnet.ts.net (tailnet only)"
      ;;
    setup-no-tailscale)
      write_env ports; write_config loopback
      ;;
    unknown-verb)
      write_env ports; write_config loopback
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  if [[ "$scenario" == "setup-no-tailscale" ]]; then
    rm -f "$tree/bin/tailscale" "$tree/bin/sudo"
  fi
  print_env
  printf 'STUB_TAILSCALE_JSON=%s\n' "$tailscale_json"
  printf 'STUB_TAILSCALE_STATUS=%s\n' "$tailscale_status"
  printf 'STUB_SERVE_STATUS=%s\n' "$serve_status"
  printf 'STUB_SERVE_STATUS_CODE=%s\n' "$serve_status_code"
  printf 'STUB_TAILSCALE_FAIL_ON=%s\n' "$fail_on"
  printf 'STUB_CMS_SYNC_CODE=%s\n' "$cms_sync_code"
  printf 'STUB_MAKE_OVERRIDE_CODE=%s\n' "$make_override_code"
  printf 'STUB_MAKE_PLAIN_CODE=%s\n' "$make_plain_code"
  [[ -z "$sudo_code" ]] || printf 'STUB_SUDO_TAILSCALE_CODE=%s\n' "$sudo_code"
  [[ -z "$dry_run" ]] || printf 'STUB_TS_DRY_RUN=%s\n' "$dry_run"
  # The `setup-no-tailscale` row runs on the coreutils-only `nobin` with no tailscale stub at all,
  # so `command -v tailscale` finds nothing on the row's PATH (the box's own tailscale is never a
  # candidate either).
  if [[ "$scenario" == "setup-no-tailscale" ]]; then
    printf 'CMS_SANDBOX_PATH=%s\n' "$tree/nobin"
  fi
  return 0
}

main "$@"
