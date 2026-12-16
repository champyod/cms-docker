#!/usr/bin/env bash
# The `db` class's sandbox tree: a throwaway copy of the scripts that still exist, `.env`, `config.toml`,
# and stub `docker`, `make` and `./cms`, so a row's answer cannot depend on whether this checkout carries
# a `.env`, and `db migrate`'s make steps and `db use`'s config sync never reach the real Makefile or the
# real `cms` shim.
#
# Usage: sandbox.sh --class <name> <scenario>. The `db migrate` gate scenarios: stopped,
# profile-missing, profile-no-db, no-database, no-terminal, ordered, tty-yes, tty-no, tty-empty.
# The `db use` scenarios: use-ok, use-already, use-old-layout, use-old-layout-migrated, use-db-missing,
# use-db-present, use-stacks, use-stacks-img, use-sync-fail, use-make-fail, use-no-core-key.
# Prints, one `NAME=value` per line, the variables the scenario runs with; the tree path is on the
# line `TREE=<path>`.
#
# The scenario picks which precondition the script should see failing. The stub `docker` answers
# `inspect` with STUB_RUNNING, `ps` with STUB_PS (a space-joined container list, split into lines by
# the stub, empty = nothing running) and `exec` with STUB_PSQL; the stub `make` appends its arguments
# to STUB_LOG and exits 1 on the STUB_FAIL_TARGET target; the stub `./cms` appends `./cms <args>` to
# the same log, exits STUB_SYNC_CODE on `config sync`, and appends a `[db_default]` section when
# STUB_OLD_LAYOUT is set — the migration the real `config sync` performs on an old-layout file.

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

write_env() {
  printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=secret\nPOSTGRES_DB=cmsdb\nPOSTGRES_PORT=5432\n' >"$tree/.env"
}

write_base_config() {
  printf '[core]\nACTIVE_DATABASE = "default"\n\n[db_default]\nPOSTGRES_DB = "cmsdb"\n' >"$tree/config.toml"
}

write_two_profiles() {
  printf '%s' '[core]
ACTIVE_DATABASE = "default"  # str; which [db_<name>] profile ./cms config sync injects as POSTGRES_*

[db_default]
POSTGRES_DB = "cmsdb"
POSTGRES_USER = "cmsuser"

[db_evaluate]
POSTGRES_DB = "cmsdb_evaluate"
POSTGRES_USER = "cmsuser"
' >"$tree/config.toml"
}

write_old_layout() {
  printf '[core]\nACTIVE_DATABASE = "default"\nPOSTGRES_DB = "cmsdb"\n' >"$tree/config.toml"
}

print_env() {
  local running="$1" psql="$2" log="$3" confirm="$4" fail_target="$5" ps="${6:-}"
  printf 'TREE=%s\nSTUB_RUNNING=%s\nSTUB_PSQL=%s\nSTUB_LOG=%s\nSTUB_CONFIRM=%s\nSTUB_FAIL_TARGET=%s\nSTUB_PS=%s\n' \
    "$tree" "$running" "$psql" "$log" "$confirm" "$fail_target" "$ps"
}

install_docker_stub() {
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  inspect)
    if [[ "${2:-}" == "-f" ]]; then printf '%s\n' "${STUB_RUNNING:-false}"; fi
    exit 0
    ;;
  ps)
    if [[ "${STUB_PS:-}" == *" "* ]]; then printf '%s\n' ${STUB_PS}; else printf '%s\n' "${STUB_PS:-}"; fi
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
}

install_build_stubs() {
  cat >"$tree/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"${STUB_LOG:-/dev/null}"
if [[ "${1:-}" == "${STUB_FAIL_TARGET:-}" ]]; then exit 1; fi
exit 0
STUB
  cat >"$tree/cms" <<'STUB'
#!/usr/bin/env bash
printf './cms %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
if [[ "${1:-} ${2:-}" == "config sync" && "${STUB_SYNC_CODE:-0}" != 0 ]]; then exit "${STUB_SYNC_CODE}"; fi
if [[ "${1:-} ${2:-}" == "config sync" && -n "${STUB_OLD_LAYOUT:-}" ]]; then
  printf '\n[db_default]\nPOSTGRES_DB = "cmsdb"\n' >>"config.toml"
fi
exit 0
STUB
  chmod +x "$tree/bin/make" "$tree/cms"
}

# The migrate-gate scenarios: the stubs the gate rows always had.
gate_scenario() {
  write_env
  write_base_config
  install_build_stubs
  case "$1" in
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
    *) fail "unknown scenario: $1" ;;
  esac
}

# The five stacks as `docker ps` names them; the stub splits this on spaces into lines.
EVERY_STACK="cms-database cms-admin-panel-next cms-contest-web-server cms-worker-1 cms-monitor"

use_scenario() {
  case "$1" in
    use-ok) print_env true 1 "$tree/order" no "" "" ;;
    use-already) print_env true 1 "$tree/order" no "" "" ;;
    use-old-layout)
      write_old_layout
      print_env true 1 "$tree/order" no "" ""
      ;;
    use-old-layout-migrated)
      printf '[core]\nACTIVE_DATABASE = "default"\nPOSTGRES_DB = "cmsdb"\nPOSTGRES_USER = "cmsuser"\n' >"$tree/config.toml"
      print_env true 1 "$tree/order" no "" ""
      printf 'STUB_OLD_LAYOUT=1\n'
      ;;
    use-db-missing) print_env true "" "$tree/order" no "" "cms-database" ;;
    use-db-present) print_env true 1 "$tree/order" no "" "cms-database" ;;
    use-stacks) print_env true 1 "$tree/order" no "" "$EVERY_STACK" ;;
    use-stacks-img)
      printf 'DEPLOYMENT_TYPE=img\n' >>"$tree/.env"
      print_env true 1 "$tree/order" no "" "$EVERY_STACK"
      ;;
    use-sync-fail)
      print_env true 1 "$tree/order" no "" ""
      printf 'STUB_SYNC_CODE=1\n'
      ;;
    use-make-fail) print_env true 1 "$tree/order" no admin "cms-database cms-admin-panel-next cms-monitor" ;;
    use-no-core-key)
      printf '[core]\nOTHER = "x"\n\n[db_default]\nPOSTGRES_DB = "cmsdb"\n\n[db_evaluate]\nPOSTGRES_DB = "cmsdb_evaluate"\n' >"$tree/config.toml"
      print_env true 1 "$tree/order" no "" ""
      ;;
    *) fail "unknown scenario: $1" ;;
  esac
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  mkdir -p "$tree/bin"
  install_docker_stub
  case "$scenario" in
    use-*)
      write_env
      write_two_profiles
      install_build_stubs
      use_scenario "$scenario"
      ;;
    *) gate_scenario "$scenario" ;;
  esac
}

main "$@"
