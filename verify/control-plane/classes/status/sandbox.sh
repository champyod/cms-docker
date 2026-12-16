#!/usr/bin/env bash
# The `status` class's sandbox tree: a throwaway copy of `scripts/__status.sh` while it still exists
# (the reference the captures were taken from before the deletion) and a stub `docker` on PATH so no
# row can reach the box's real daemon. The stub is switched by `STUB_STATUS_LIST` — one entry per
# container as `name:service:privileged`, comma separated — and answers every subcommand the script
# calls: `ps --format '{{.Names}}\t{{.Label …}}'` from the list, `ps -q` with one id per container,
# `inspect` with one `name|flag|service` line per id, `ps -q` failing on `STUB_STATUS_PS_FAIL=1`,
# and `stats` / `network inspect` / `volume ls` / `system df -v` with canned text.
#
# Usage: sandbox.sh <scenario>, one of all, none, offenders, ps-failed, prefix.
# Prints, one `NAME=value` per line, the variables the scenario runs with; the tree path is on the
# line `TREE=<path>`.
#
# Stub switches the row's environment carries:
#   STUB_STATUS_LIST     `name:service:privileged` entries, comma separated (order = ps order)
#   STUB_STATUS_PS_FAIL  `1` makes `ps -q` exit 1 (the docker daemon unreachable shape)
#   STUB_LOG             the file the stub appends one line per call to (argv only; used as `order`)

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "status sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts" "$tree/bin"
  # The script under test is copied only while it still exists: the class rows were captured from
  # it before the deletion, and the binary is what answers them now.
  [[ -f "$ROOT/scripts/__status.sh" ]] || true
  if [[ -f "$ROOT/scripts/__status.sh" ]]; then cp "$ROOT/scripts/__status.sh" "$tree/scripts/"; fi
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
log="${STUB_LOG:-/dev/null}"
line="$*"
line="${line//$'\t'/\\t}"
printf 'docker %s\n' "$line" >>"$log"
list="${STUB_STATUS_LIST:-}"
entries=()
if [[ -n "$list" ]]; then
  IFS=',' read -r -a entries <<<"$list"
fi
field_of() { # field_of <entry> <index>: 1 name, 2 service, 3 privileged
  local rest="${1#*:}"
  case "$2" in
    1) printf '%s' "${1%%:*}" ;;
    2) printf '%s' "${rest%%:*}" ;;
    3) printf '%s' "${rest##*:}" ;;
  esac
}
case "${1:-}" in
  ps)
    if [[ "$*" == *" -q"* ]]; then
      [[ "${STUB_STATUS_PS_FAIL:-0}" != 1 ]] || { echo "Cannot connect to the Docker daemon" >&2; exit 1; }
      for entry in "${entries[@]}"; do printf '%s\n' "$(field_of "$entry" 1)"; done
      exit 0
    fi
    if [[ "$*" == *"table"* ]]; then
      printf 'NAMES\tIMAGE\tSTATUS\tPORTS\n'
      if [[ "$*" == *"--filter"* ]]; then
        line="$*"
        line="${line//$'\t'/\\t}"
        printf 'FILTERS %s\n' "$line"
        exit 0
      fi
      for entry in "${entries[@]}"; do printf '%s\timg/%s\trunning\t0.0.0.0:80\n' "$(field_of "$entry" 1)" "$(field_of "$entry" 2)"; done
      exit 0
    fi
    for entry in "${entries[@]}"; do printf '%s\t%s\n' "$(field_of "$entry" 1)" "$(field_of "$entry" 2)"; done
    exit 0
    ;;
  inspect)
    for id in "${@:3}"; do
      for entry in "${entries[@]}"; do
        if [[ "$(field_of "$entry" 1)" == "$id" ]]; then
          printf '/%s|%s|%s\n' "$id" "$(field_of "$entry" 3)" "$(field_of "$entry" 2)"
        fi
      done
    done
    exit 0
    ;;
  stats) printf 'NAME\tCPU\tMEM USAGE / LIMIT\tNET I/O\ncms-database\t0.50%%\t120MiB / 1GiB\t1kB / 2kB\n' ; exit 0 ;;
  network)
    [[ "${2:-}" == inspect ]] || exit 1
    printf 'cms-database: 172.18.0.2/16\ncms-worker-0: 172.18.0.9/16\n'
    exit 0
    ;;
  volume)
    [[ "${2:-}" == ls ]] || exit 1
    printf 'DRIVER    VOLUME NAME\nlocal     cms_pgdata\nlocal     cms_uploads\n'
    exit 0
    ;;
  system)
    [[ "${2:-}" == df ]] || exit 1
    printf 'TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE\n'
    printf 'Images          12        3         4.2GB     2.1GB\n'
    printf 'Containers      3         2         120MB     60MB\n'
    printf 'Local Volumes   2         2         340MB     0B\n'
    printf 'cms_pgdata      1         1         340MB     0B\n'
    printf 'Build Cache     0         0         0B        0B\n'
    exit 0
    ;;
esac
exit 1
STUB
  chmod +x "$tree/bin/docker"
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_STATUS_LIST=%s\n' "$1"
  printf 'STUB_STATUS_PS_FAIL=%s\n' "${2:-0}"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  local services="database log-service resource-service scoring-service checker-service admin-panel-next admin-web-server ranking-web-server evaluation-service proxy-service contest-web-server nginx-proxy worker monitor"
  local list="" svc
  case "$scenario" in
    all)
      for svc in $services; do
        if [[ "$svc" == worker ]]; then list+="cms-worker-0:worker:true,"; else list+="cms-${svc}:${svc}:false,"; fi
      done
      print_env "${list%,}" 0
      ;;
    none) print_env "" 0 ;;
    offenders)
      list="cms-database:database:false,cms-resource-service-0:resource-service:true,cms-worker-0:worker:true,cms-monitor:monitor:false"
      print_env "$list" 0
      ;;
    ps-failed)
      for svc in $services; do list+="cms-${svc}:${svc}:false,"; done
      print_env "${list%,}" 1
      ;;
    prefix)
      list="cms.database:database:true,cms-database2:database:false,cms-worker-0:worker:false,cms-worker-2:worker-2:true,cms-log:log-service:true,cms-monitor:monitor:true,plain::true"
      print_env "$list" 0
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
