#!/usr/bin/env bash
# The `contest` class's sandbox tree: a throwaway copy of the scripts that still exist, a `.env`
# (except for the `no-env` scenario), and a stub `docker` whose `ps` answers the running container
# names and whose `exec` records the full argv and answers the six psql calls `contest set-active`
# issues, picked from the SQL it is handed.
#
# Usage: sandbox.sh <scenario>, one of no-env, ok, already, bound, no-table, no-services, missing,
# no-container, no-password. Prints, one `NAME=value` per line, the variables the scenario runs
# with; the tree path is on the line `TREE=<path>`.
#
# `STUB_PS` is a space-joined list of running containers (split into lines by the stub, empty =
# nothing running); `STUB_BOUND` is what a registry holding a contest-bound server answers with;
# `STUB_COUNT` is the answer to `SELECT count(*) FROM contests WHERE id = <id>`; `STUB_ACTIVE` is the
# answer to `SELECT id FROM contests WHERE is_active ...`; `STUB_TABLE` is the answer to the contests
# `to_regclass` probe; `STUB_SERVICES` is the answer to the services `to_regclass` probe.
# `STUB_LOG` is the file the stub appends one line per `docker` call to: `ps <args>`, then for every
# `exec` the whole argv verbatim — a `PGPASSWORD=<value>` argument would show up as
# `PGPASSWORD=<SECRET-IN-ARGV>`, so a row whose order carries none is one whose password rode the
# environment and only its name was on the command line.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "contest sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin"
  # The script under test is copied only while it still exists: the class rows were captured from
  # it before the deletion, and the binary is what answers them now.
  [[ -f "$ROOT/scripts/__contest_set_active.sh" ]] &&
    cp "$ROOT/scripts/__contest_set_active.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

write_env() {
  printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=secret\nPOSTGRES_DB=cmsdb\n' >"$tree/.env"
}

install_docker_stub() {
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
log="${STUB_LOG:-/dev/null}"
case "${1:-}" in
  ps)
    printf 'ps %s\n' "$*" >>"$log"
    if [[ "${STUB_PS:-}" == *" "* ]]; then printf '%s\n' ${STUB_PS}; else printf '%s\n' "${STUB_PS:-}"; fi
    exit 0
    ;;
  exec)
    sql="" prev=""
    for a in "$@"; do
      [[ "$prev" == "-c" ]] && sql="$a"
      prev="$a"
    done
    line="exec"
    for a in "$@"; do
      case "$a" in
        PGPASSWORD=*) line+=" PGPASSWORD=<SECRET-IN-ARGV>" ;;
        *) line+=" $a" ;;
      esac
    done
    printf '%s\n' "$line" >>"$log"
    case "$sql" in
      *"to_regclass('public.contests')"*) printf '%s\n' "${STUB_TABLE:-t}" ; exit 0 ;;
      *"to_regclass('public.services')"*) printf '%s\n' "${STUB_SERVICES:-t}" ; exit 0 ;;
      *"FROM services WHERE role"*)       printf '%s\n' "${STUB_BOUND:-}" ; exit 0 ;;
      *"WHERE id ="*)                     printf '%s\n' "${STUB_COUNT:-1}" ; exit 0 ;;
      *"WHERE is_active"*)                printf '%s\n' "${STUB_ACTIVE:-}" ; exit 0 ;;
      *"UPDATE contests"*)                printf 'UPDATE 1\n' ; exit 0 ;;
      *)                                  printf '\n' ; exit 0 ;;
    esac
    ;;
esac
exit 0
STUB
  chmod +x "$tree/bin/docker"
}

print_env() {
  local ps="$1" bound="${2:-}" count="${3:-1}" active="${4:-}" table="${5:-t}" services="${6:-t}"
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_PS=%s\n' "$ps"
  printf 'STUB_BOUND=%s\n' "$bound"
  printf 'STUB_COUNT=%s\n' "$count"
  printf 'STUB_ACTIVE=%s\n' "$active"
  printf 'STUB_TABLE=%s\n' "$table"
  printf 'STUB_SERVICES=%s\n' "$services"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  install_docker_stub
  case "$scenario" in
    no-env) print_env cms-database ;;
    ok)
      write_env
      print_env cms-database "" 1 ""
      ;;
    already)
      write_env
      print_env cms-database "" 1 3
      ;;
    bound)
      write_env
      print_env cms-database "cms-contest-web-server-1 -> contest 8" 1 ""
      ;;
    no-table)
      write_env
      print_env cms-database "" 1 "" ""
      ;;
    no-services)
      write_env
      print_env cms-database "" 1 "" t ""
      ;;
    missing)
      write_env
      print_env cms-database "" 0 ""
      ;;
    no-container)
      write_env
      print_env "" "" 1 ""
      ;;
    no-password)
      printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=\nPOSTGRES_DB=cmsdb\n' >"$tree/.env"
      print_env cms-database
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
