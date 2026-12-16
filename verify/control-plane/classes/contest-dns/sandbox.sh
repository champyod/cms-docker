#!/usr/bin/env bash
# The `contest-dns` class's sandbox tree: a throwaway copy of `scripts/__contest_dns_refresh.sh`
# while it still exists (the reference the captures are taken from before the deletion), a stub
# `docker` and a stub `docker-compose` on PATH so no row can reach the box's real daemon, an nginx
# or a compose project, and the compose files the flags are read from.
#
# Usage: sandbox.sh <scenario>. Prints one `NAME=value` per line; the tree path is on `TREE=<path>`
# and `STUB_LOG=<tree>/order` is the file both stubs append one line per call to (argv only).
#
# Stub switches the row's environment carries:
#   STUB_NGINX_LIST     the `docker ps --format '{{.Names}}'` answer: `up` prints `cms-nginx-contest`
#                       as the only line, `none` prints nothing (any other value is printed as is,
#                       one name per line)
#   STUB_COMPOSE_OK     `1` (default) makes `docker compose version` exit 0; `0` makes it exit 1, so
#                       the script falls back to `docker-compose`
#   STUB_DOCKER_CODE    the stub `docker exec` exit code (default 0; `ps` and `inspect` exit 0)
#   STUB_COMPOSE_FILES  which compose files the tree carries: `both` (default), `main` (only
#                       docker-compose.yml) or `none`
#   STUB_LOG            where both stubs append `docker …` / `docker-compose …` lines (used as
#                       `order`)
#
# Scenarios: `default` (nginx up, compose v2, both compose files), `nginx-down` (no
# cms-nginx-contest line), `legacy-compose` (`docker compose version` exits 1), `no-compose-files`
# (neither compose file in the tree), `reload-fail` (docker exec exits 1).
set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "contest-dns sandbox: $1" >&2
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
  if [[ -f "$ROOT/scripts/__contest_dns_refresh.sh" ]]; then
    cp "$ROOT/scripts/__contest_dns_refresh.sh" "$tree/scripts/"
  fi
}

# The compose files the flags are read from: both by default, either one or none per scenario.
install_compose_files() {
  case "$1" in
    both)
      printf 'services: {}\n' >"$tree/docker-compose.yml"
      printf 'services: {}\n' >"$tree/docker-compose.override.yml"
      ;;
    main) printf 'services: {}\n' >"$tree/docker-compose.yml" ;;
    none) ;;
    *) fail "unknown compose files: $1" ;;
  esac
}

# Every docker call records its argv; `ps` answers the configured list, `inspect` answers the
# web server's health word, `exec` exits `STUB_DOCKER_CODE`, and `compose version` answers
# `STUB_COMPOSE_OK`, so no row reaches a real daemon.
install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
printf 'docker %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
case "${1:-}" in
  ps)
    case "${STUB_NGINX_LIST:-}" in
      up) printf 'cms-nginx-contest\n' ;;
      ""|none) ;;
      *) printf '%s\n' "${STUB_NGINX_LIST}" ;;
    esac
    exit 0
    ;;
  inspect) printf 'healthy\n'; exit 0 ;;
  exec) exit "${STUB_DOCKER_CODE:-0}" ;;
  compose)
    [[ "${2:-}" == "version" ]] || exit 0
    [[ "${STUB_COMPOSE_OK:-1}" == "0" ]] && exit 1
    exit 0
    ;;
esac
exit 1
STUB
}

# The legacy compose binary: the fallback `compose_cmd` picks when `docker compose version` fails.
install_legacy_compose_stub() {
  stub "$tree/bin/docker-compose" <<'STUB'
printf 'docker-compose %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
exit 0
STUB
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_NGINX_LIST=%s\n' "$1"
  printf 'STUB_COMPOSE_OK=%s\n' "$2"
  printf 'STUB_DOCKER_CODE=%s\n' "$3"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  install_docker_stub
  install_legacy_compose_stub
  case "$scenario" in
    default)
      install_compose_files both
      print_env up 1 0
      ;;
    nginx-down)
      install_compose_files both
      print_env none 1 0
      ;;
    legacy-compose)
      install_compose_files both
      print_env up 0 0
      ;;
    no-compose-files)
      install_compose_files none
      print_env up 1 0
      ;;
    reload-fail)
      install_compose_files both
      print_env up 1 1
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
