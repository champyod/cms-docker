#!/usr/bin/env bash
# The `contest` class's sandbox tree: a throwaway copy of the scripts that still exist, a `.env`
# (except for the `no-env` scenario), and a stub `docker` whose `ps` answers the running container
# names and whose `exec` either records the full argv and answers the six psql calls
# `contest set-active` issues, picked from the SQL it is handed, or — for the `create-*` scenarios
# — records the `contest create` python hand-off (its argv and the program text on stdin).
#
# Usage: sandbox.sh <scenario>, one of no-env, ok, already, bound, no-table, no-services, missing,
# no-container, no-password (the `contest set-active` shapes), and yaml-dry, yaml-create,
# json-dry, json-create, invalid-name, unknown-option, missing-file, no-file, no-type, help,
# no-yq, no-jq. Prints, one `NAME=value` per line, the variables the scenario runs with; the tree
# path is on the line `TREE=<path>`.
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
#
# The `create-*` scenarios put the `contest create` fixtures in the tree (`contests.yaml` with two
# contests, `contests.json` with one, `contests-bad.json` with one whose name is not token-safe) and
# a stub `python3` that logs `python3 <argv> | <program>` and echoes the program's created line, so
# a row shows the whole hand-off without a database. `yq` and `jq` are the real binaries on the
# caller's PATH: the shell extracted with them, and the port spawns the identical queries. A
# `no-yq` / `no-jq` scenario prints `CMS_SANDBOX_PATH` pointing at a PATH with neither tool.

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
  # The scripts under test are copied only while they still exist: the class rows were captured
  # from them before the deletion, and the binary is what answers them now.
  for script in __contest_set_active.sh __create_contests.sh; do
    [[ -f "$ROOT/scripts/$script" ]] || continue
    cp "$ROOT/scripts/$script" "$tree/scripts/"
  done
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

# The `contest create` fixtures: a YAML file with two contests (one with every field, one relying
# on the `// default` fallbacks), a JSON file with one contest and defaults, and a JSON file whose
# name is not cookie-token safe.
write_fixtures() {
  cat >"$tree/contests.yaml" <<'YAML'
contests:
  - name: practice-2024
    description: A practice contest
    start_time: 2024-03-01T10:00:00
    end_time: 2024-03-01T12:00:00
    token_mode: finite
    token_max_number: 100
    token_gen_time: 30
    max_submission_number: 50
    min_submission_interval: 60
  - name: advanced_2024
    description: Expert level problems
    start_time: 2024-03-08T14:00:00
    end_time: 2024-03-08T17:00:00
YAML
  cat >"$tree/contests.json" <<'JSON'
{
  "contests": [
    {
      "name": "json-contest",
      "description": "From JSON",
      "start_time": "2024-04-01T09:00:00",
      "end_time": "2024-04-01T11:00:00"
    }
  ]
}
JSON
  cat >"$tree/contests-bad.json" <<'JSON'
{
  "contests": [
    {
      "name": "bad name!",
      "description": "Invalid",
      "start_time": "2024-04-01T09:00:00",
      "end_time": "2024-04-01T11:00:00"
    }
  ]
}
JSON
  printf 'contests: not a mapping\n' >"$tree/contests.txt"
}

# The `python3` stub of the create rows: it logs how it was called (the full argv) plus the program
# text it read from stdin, and answers the program's own last line with the name it was handed.
install_python_stub() {
  cat >"$tree/bin/python3" <<'STUB'
#!/usr/bin/env bash
log="${STUB_LOG:-/dev/null}"
input="$(cat)"
{
  printf 'python3 %s\n' "$*"
  printf '%s\n' "$input"
} >>"$log"
printf '✓ Created contest: %s (ID: 1)\n' "$2"
exit 0
STUB
  chmod +x "$tree/bin/python3"
}

# A `no-yq` / `no-jq` row runs with a PATH that holds the coreutils the script's own prologue
# needs (`dirname`, `pwd`, …) and the stub `python3`, but neither `yq` nor `jq`: the script's
# `command -v` and the binary's lookup both walk it and find no extractor.
print_path_less() {
  local dir="$tree/tool-less" tool path
  mkdir -p "$dir"
  for tool in cat dirname pwd tail tr; do
    path="$(command -v "$tool" 2>/dev/null || true)"
    [[ -n "$path" ]] || continue
    ln -sf "$path" "$dir/$tool"
  done
  ln -sf "$(command -v bash)" "$dir/bash"
  ln -sf "$(command -v sh)" "$dir/sh"
  cp "$tree/bin/python3" "$dir/python3"
  printf 'CMS_SANDBOX_PATH=%s\n' "$dir"
}

# The create rows run in the tree's root as the working directory (the shim does), so the usage
# line the script printed names `$0` the way the operator typed it.
print_create_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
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
    # The `contest create` hand-off: `docker exec -i cms-log-service python3 - <9 values>` — the
    # program text arrives on stdin, so log the argv and a marker for the program and answer the
    # program's own last line with the name that rode argv.
    if [[ "${4:-}" == "python3" && "${5:-}" == "-" ]]; then
      input="$(cat)"
      {
        printf 'exec %s\n' "$*"
        printf 'program %s bytes, last line: %s\n' "${#input}" "$(printf '%s' "$input" | tail -n 1)"
      } >>"$log"
      printf '✓ Created contest: %s (ID: 1)\n' "${6:-}"
      exit 0
    fi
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
    yaml-dry | yaml-create | json-dry | json-create | invalid-name | unknown-option | missing-file | no-file | no-type | help)
      write_fixtures
      install_python_stub
      print_create_env
      ;;
    no-yq | no-jq)
      write_fixtures
      install_python_stub
      print_create_env
      print_path_less
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
