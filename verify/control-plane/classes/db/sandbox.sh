#!/usr/bin/env bash
# The `db` class's sandbox tree: a throwaway copy of the scripts that still exist, `.env`,
# `config.toml`, and stub `docker` and `make` on PATH, so a row's answer cannot depend on whether this
# checkout carries a `.env` and `db migrate`'s make steps never reach the real Makefile.
#
# Usage: sandbox.sh --class <name> <scenario>, one of stopped, profile-missing, profile-no-db,
# no-database, no-terminal, ordered, tty-yes, tty-no, tty-empty. Prints, one `NAME=value` per line, the
# variables the scenario runs with; the tree path is on the line `TREE=<path>`.
#
# The scenario picks which precondition the script should see failing. The stub `docker` answers
# `inspect` with STUB_RUNNING and `exec` with STUB_PSQL; the stub `make` appends its arguments to
# STUB_LOG and exits 1 on the STUB_FAIL_TARGET target.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "db sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib"
  cp "$ROOT/scripts/__apply_sql.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

print_env() {
  local running="$1" psql="$2" log="$3" confirm="$4" fail_target="$5"
  printf 'TREE=%s\nSTUB_RUNNING=%s\nSTUB_PSQL=%s\nSTUB_LOG=%s\nSTUB_CONFIRM=%s\nSTUB_FAIL_TARGET=%s\n' \
    "$tree" "$running" "$psql" "$log" "$confirm" "$fail_target"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=secret\nPOSTGRES_DB=cmsdb\nPOSTGRES_PORT=5432\n' >"$tree/.env"
  printf '[core]\nACTIVE_DATABASE = "default"\n\n[db_default]\nPOSTGRES_DB = "cmsdb"\n' >"$tree/config.toml"
  mkdir -p "$tree/bin"
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  inspect)
    if [[ "${2:-}" == "-f" ]]; then printf '%s\n' "${STUB_RUNNING:-false}"; fi
    exit 0
    ;;
  exec)
    printf '%s' "${STUB_PSQL-1}"
    exit 0
    ;;
esac
exit 0
STUB
  chmod +x "$tree/bin/docker"
  cat >"$tree/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${STUB_LOG:-/dev/null}"
if [[ "${1:-}" == "${STUB_FAIL_TARGET:-}" ]]; then exit 1; fi
exit 0
STUB
  chmod +x "$tree/bin/make"
  case "$scenario" in
    stopped) print_env false 1 "" no "" ;;
    profile-missing)
      printf '[core]\nACTIVE_DATABASE = "ghost"\n' >"$tree/config.toml"
      print_env true 1 "" no ""
      ;;
    profile-no-db)
      printf '[core]\nACTIVE_DATABASE = "default"\n\n[db_default]\nPOSTGRES_USER = "cmsuser"\n' >"$tree/config.toml"
      print_env true 1 "" no ""
      ;;
    no-database) print_env true "" "" no "" ;;
    no-terminal) print_env true 1 "" no "" ;;
    ordered) print_env true 1 "$tree/order" yes prisma-sync ;;
    tty-yes | tty-no | tty-empty) print_env true 1 "$tree/order" tty prisma-sync ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
