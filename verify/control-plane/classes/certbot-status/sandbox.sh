#!/usr/bin/env bash
# The `certbot-status` class's sandbox tree: a throwaway copy of `scripts/__certbot_status.sh`
# while it still exists (the reference the captures are taken from before the deletion), a stub
# `docker` on PATH so no row can reach the box's real daemon or a real certbot, the `.env` the
# lineage is read from and the `config/letsencrypt` tree the status and the lineage directory live
# in.
#
# Usage: sandbox.sh <scenario>. Prints one `NAME=value` per line; the tree path is on `TREE=<path>`
# and `STUB_LOG=<tree>/order` is the file the stub appends one line per call to (argv only).
#
# Stub switches the row's environment carries:
#   STUB_CERTBOT_LIST  the `docker ps --format '{{.Names}}'` answer: `up` prints `grader-certbot`
#                      as the only line, `none` prints nothing (any other value is printed as is,
#                      one name per line)
#   STUB_LOG           where the stub appends `docker …` lines (used as `order`)
#
# Scenarios name the tree shape: `no-domain` (no `.env`, no status), `not-running` (`.env` sets
# DOMAIN_NAME, no grader-certbot line), `present` (the lineage directory exists), `ok-absent`
# (`ok` status, no lineage directory), `pending` / `pending-detail`, `error` / `error-detail`,
# `no-status` (no status file) and `blank-status` (an empty status file), `env-wins` (`.env` sets
# DOMAIN_NAME while the row's inherited environment sets another value).
set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "certbot-status sandbox: $1" >&2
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
  if [[ -f "$ROOT/scripts/__certbot_status.sh" ]]; then
    cp "$ROOT/scripts/__certbot_status.sh" "$tree/scripts/"
  fi
}

# Every docker call records its argv; `ps` answers the configured list, so no row reaches a real
# daemon or a real certbot container.
install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
printf 'docker %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
case "${1:-}" in
  ps)
    case "${STUB_CERTBOT_LIST:-}" in
      up) printf 'grader-certbot\n' ;;
      ""|none) ;;
      *) printf '%s\n' "${STUB_CERTBOT_LIST}" ;;
    esac
    exit 0
    ;;
esac
exit 1
STUB
}

# The `.env` the script sources: the domain key that names the lineage.
install_env() {
  mkdir -p "$tree"
  printf 'DOMAIN_NAME=%s\n' "$1" >"$tree/.env"
}

# The status file the certbot container writes: its first line is `<state> [detail]`.
install_status() {
  mkdir -p "$tree/config/letsencrypt"
  printf '%s\n' "$1" >"$tree/config/letsencrypt/certbot-status"
}

# The lineage directory certbot writes once a certificate exists.
install_lineage() {
  mkdir -p "$tree/config/letsencrypt/live/$1"
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_CERTBOT_LIST=%s\n' "$1"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  install_docker_stub
  case "$scenario" in
    no-domain) print_env none ;;
    not-running)
      install_env x.example.org
      print_env none
      ;;
    present)
      install_env x.example.org
      install_lineage x.example.org
      print_env up
      ;;
    ok-absent)
      install_env x.example.org
      install_status ok
      print_env up
      ;;
    pending)
      install_env x.example.org
      install_status pending
      print_env up
      ;;
    pending-detail)
      install_env x.example.org
      install_status 'pending waiting for the acme token'
      print_env up
      ;;
    error)
      install_env x.example.org
      install_status error
      print_env up
      ;;
    error-detail)
      install_env x.example.org
      install_status 'error dns-01 challenge failed'
      print_env up
      ;;
    no-status)
      install_env x.example.org
      print_env up
      ;;
    blank-status)
      install_env x.example.org
      install_status ''
      print_env up
      ;;
    env-wins)
      install_env dotenv.example.org
      install_lineage dotenv.example.org
      print_env up
      ;;
    rank-wins)
      printf 'ADMIN_DOMAIN=admin.example.org\nRANKING_DOMAIN=rank.example.org\n' >"$tree/.env"
      install_lineage admin.example.org
      print_env up
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
