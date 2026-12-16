#!/usr/bin/env bash
# The `worker` class's sandbox tree: a throwaway copy of `scripts/__worker_tui.sh` and its `__lib`
# while the script still exists (the reference the captures are taken from, and the relay target
# `cms-worker` hands the mutating sub-verbs to), the `.env` and `config.toml` fixtures the fleet
# registry reads, and stubs on PATH so no row can reach the box's real docker or hostname.
#
# Usage: sandbox.sh <scenario>. Prints, one `NAME=value` per line, the variables the scenario runs
# with; the tree path is on the line `TREE=<path>`.
#
# The stub `docker` answers only `docker inspect -f <fmt> cms-worker-<shard>`: the state from
# `STUB_WORKER_STATES` (`<shard>=<state>` entries, comma separated; a missing shard is absent) and,
# for a running container, the health from `STUB_WORKER_HEALTH` (`<shard>=<health>`, comma
# separated; a missing shard prints nothing). Every other docker subcommand refuses without running
# anything. The stub `hostname` answers `-s` = `box`, `-f` = `box.lan`, `-I` = `10.0.0.5 10.0.0.9`.
#
# Scenario fixtures: `fleet` (two shards, one local one remote, with overrides and drift),
# `empty` (no WORKER rows), `drift` (config.toml-only, .env-only and mismatched shards with their
# warnings), `bad-port` (a WORKER_2 row whose port is not numeric), `no-env-ci` (no `.env`),
# `no-env-deploy` (no `.env`, for the relayed `deploy` refusal), `no-config` (no `config.toml`),
# `usage` (the full fixture, for the usage/refusal rows), `relay` (the full fixture, for the
# attach relay).

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "worker sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin"
  if [[ -f "$ROOT/scripts/__worker_tui.sh" ]]; then cp "$ROOT/scripts/__worker_tui.sh" "$tree/scripts/"; fi
  if [[ -f "$ROOT/scripts/__lib/common.sh" ]]; then cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"; fi
  if [[ -f "$ROOT/scripts/__lib/form.sh" ]]; then cp "$ROOT/scripts/__lib/form.sh" "$tree/scripts/__lib/"; fi
  if [[ -f "$ROOT/scripts/__lib/worker_secrets.sh" ]]; then cp "$ROOT/scripts/__lib/worker_secrets.sh" "$tree/scripts/__lib/"; fi
  install_docker_stub
  install_hostname_stub
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

# `docker inspect -f <fmt> cms-worker-<shard>`: state from `STUB_WORKER_STATES`, health from
# `STUB_WORKER_HEALTH`; every other call exits 1 and prints nothing.
install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
if [[ "${1:-}" != inspect ]]; then
  echo "docker stub: refused $*" >&2
  exit 1
fi
fmt="${3:-}"; name="${5:-${4:-}}"
shard="${name#cms-worker-}"
lookup() { # lookup <list> <shard>
  local entry
  IFS=',' read -r -a entries <<<"$1"
  for entry in "${entries[@]}"; do
    [[ "${entry%%=*}" == "$shard" ]] && { printf '%s' "${entry#*=}"; return 0; }
  done
  return 1
}
case "$fmt" in
  '{{.State.Status}}')
    lookup "${STUB_WORKER_STATES:-}" "$shard" || exit 1
    ;;
  *Healthcheck*)
    lookup "${STUB_WORKER_HEALTH:-}" "$shard" || exit 1
    ;;
  *)
    echo "docker stub: unknown format $fmt" >&2
    exit 1
    ;;
esac
STUB
}

install_hostname_stub() {
  stub "$tree/bin/hostname" <<'STUB'
case "${1:-}" in
  -s) printf 'box\n' ;;
  -f) printf 'box.lan\n' ;;
  -I) printf '10.0.0.5 10.0.0.9\n' ;;
  *) printf 'box\n' ;;
esac
STUB
}

write_config() { # write_config <fleet|empty|drift|bad-port>
  case "$1" in
    fleet|usage|relay)
      cat >"$tree/config.toml" <<'CONF'
# fixture config
[worker]
WORKER_0 = "0.0.0.0:26000"      # local by the literal
WORKER_1 = "10.0.0.5:26001"     # local by hostname -I
WORKER_3 = "10.0.0.99:26003"    # remote
WORKER_SHARD0_MEMORY = "1G"
WORKER_SHARD1_CPU = "2"
WORKER_SHARD3_LOCAL = 1
WORKER_MEMORY_LIMIT = "768M"
WORKER_CPU_LIMIT = "1.5"

[core]
WORKER_9 = "10.0.0.9:26999"
CONF
      ;;
    empty)
      cat >"$tree/config.toml" <<'CONF'
# fixture config
[worker]
WORKER_MEMORY_LIMIT = "768M"
CONF
      ;;
    drift)
      cat >"$tree/config.toml" <<'CONF'
[worker]
WORKER_0 = "0.0.0.0:26000"
WORKER_1 = "10.0.0.5:26001"
WORKER_2 = "10.0.0.2:26002"
WORKER_SHARD0_MEMORY = "1G"
CONF
      ;;
    bad-port)
      cat >"$tree/config.toml" <<'CONF'
[worker]
WORKER_0 = "0.0.0.0:26000"
WORKER_2 = "10.0.0.2:notaport"
WORKER_1 = "10.0.0.5:26001"
CONF
      ;;
  esac
}

write_env() { # write_env <fleet|empty|drift|bad-port|none>
  case "$1" in
    fleet|usage|relay)
      cat >"$tree/.env" <<'ENV'
WORKER_0=0.0.0.0:26000
WORKER_1=10.0.0.5:26001
WORKER_3=10.0.0.99:26003
WORKER_SHARD0_MEMORY=1G
WORKER_SHARD1_CPU=2
WORKER_SHARD3_LOCAL=1
WORKER_MEMORY_LIMIT=768M
WORKER_CPU_LIMIT=1.5
ENV
      ;;
    empty)
      printf 'WORKER_MEMORY_LIMIT=768M\n' >"$tree/.env"
      ;;
    drift)
      cat >"$tree/.env" <<'ENV'
WORKER_0=0.0.0.0:26000
WORKER_1=10.0.0.6:26001
WORKER_5=10.0.0.5:26005
WORKER_SHARD0_MEMORY=1G
ENV
      ;;
    bad-port)
      cat >"$tree/.env" <<'ENV'
WORKER_0=0.0.0.0:26000
WORKER_2=10.0.0.2:notaport
WORKER_1=10.0.0.5:26001
ENV
      ;;
    none) rm -f "$tree/.env" ;;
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
  local states="" health=""
  case "$scenario" in
    fleet)
      write_config fleet; write_env fleet
      states="0=running,1=running,3=running"
      health="0=healthy,1=unhealthy,3=starting"
      ;;
    fleet-unknown)
      write_config fleet; write_env fleet
      states="0=paused,1=running,3=exited"
      health="1=none"
      ;;
    empty)
      write_config empty; write_env empty
      ;;
    drift)
      write_config drift; write_env drift
      states="0=exited,1=running,2=dead"
      health="1=starting"
      ;;
    bad-port)
      write_config bad-port; write_env bad-port
      states="0=running,1=absent"
      health="0=healthy"
      ;;
    no-env-ci)
      write_config fleet; write_env none
      ;;
    no-env-deploy)
      write_config fleet; write_env none
      ;;
    no-config)
      write_config fleet; write_env fleet; rm -f "$tree/config.toml"
      ;;
    usage)
      write_config usage; write_env usage
      ;;
    relay)
      write_config relay; write_env relay
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  print_env
  printf 'STUB_WORKER_STATES=%s\n' "$states"
  printf 'STUB_WORKER_HEALTH=%s\n' "$health"
  return 0
}

main "$@"
