#!/usr/bin/env bash
# The `proxy-reload` class's sandbox tree: a throwaway copy of `scripts/__domain_proxy_reload.sh`
# while it still exists (the reference the captures are taken from before the deletion), a stub
# `scripts/__domain.sh` (the domain tool the script hands the front render to) and a stub `docker`
# on PATH so no row can reach the box's real daemon, an nginx or a real front.
#
# Usage: sandbox.sh <scenario>. Prints one `NAME=value` per line; the tree path is on `TREE=<path>`
# and `STUB_LOG=<tree>/order` is the file both stubs append one line per call to (argv only).
#
# Stub switches the row's environment carries:
#   STUB_PROXY_LIST    the `docker ps` answer: `up` prints `grader-nginx-proxy` as the only line,
#                      `none` prints nothing (any other value is printed as is, one name per line)
#   STUB_DOMAIN_CODE   the stub `scripts/__domain.sh` exit code (default 0)
#   STUB_DOCKER_CODE   the stub `docker exec` exit code (default 0; `ps` always exits 0)
#   STUB_LOG           where both stubs append `docker …` / `domain <argv>` lines (used as `order`)
#
# Scenarios: `default` (front up, domain ok), `no-front` (no grader-nginx-proxy line),
# `domain-fail` (the domain stub exits 1), `reload-fail` (docker exec exits 1),
# `domain-and-reload-fail` (both exit 1).
set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "proxy-reload sandbox: $1" >&2
  exit 2
}

tree=""

stub() {
  mkdir -p "$(dirname "$1")"
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

# The script under test is copied only while it still exists: the class rows were captured from
# it before the deletion, and the binary is what answers them now.
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts" "$tree/bin"
  if [[ -f "$ROOT/scripts/__domain_proxy_reload.sh" ]]; then
    cp "$ROOT/scripts/__domain_proxy_reload.sh" "$tree/scripts/"
  fi
}

# The domain tool: the render the proxy reload hands the front to. It records its argv and exits
# `STUB_DOMAIN_CODE`; the real `__domain.sh` would render nginx config and reload docker.
install_domain_stub() {
  stub "$tree/scripts/__domain.sh" <<'STUB'
printf 'domain %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
exit "${STUB_DOMAIN_CODE:-0}"
STUB
}

# Every docker call records its argv; `ps` answers the configured list and `exec` exits
# `STUB_DOCKER_CODE`, so the reload rows never reach a real daemon.
install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
printf 'docker %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
case "${1:-}" in
  ps)
    case "${STUB_PROXY_LIST:-}" in
      up) printf 'grader-nginx-proxy\n' ;;
      ""|none) ;;
      *) printf '%s\n' "${STUB_PROXY_LIST}" ;;
    esac
    exit 0
    ;;
  exec) exit "${STUB_DOCKER_CODE:-0}" ;;
esac
exit 1
STUB
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_PROXY_LIST=%s\n' "$1"
  printf 'STUB_DOMAIN_CODE=%s\n' "$2"
  printf 'STUB_DOCKER_CODE=%s\n' "$3"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  install_domain_stub
  install_docker_stub
  case "$scenario" in
    default) print_env up 0 0 ;;
    no-front) print_env none 0 0 ;;
    domain-fail) print_env up 1 0 ;;
    reload-fail) print_env up 0 1 ;;
    domain-and-reload-fail) print_env up 1 1 ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
