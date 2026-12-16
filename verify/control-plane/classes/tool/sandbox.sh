#!/usr/bin/env bash
# The `tool` class's sandbox tree: a throwaway copy of the three scripts while they still exist, an
# optional `.env`, and the stubs the resolver's probes spawn — `docker` (answers `ps`, `exec … test
# -f`, `exec … sh -lc 'command -v X'` and a probe `--version` from the scenario's switches),
# `timeout` (records its argv, then runs `docker` from PATH the way the real one runs the command),
# and the host runners a scenario puts on PATH (`prisma`, `tsx`, `pnpm`, `bun`, `npx`).
#
# Usage: sandbox.sh <scenario>. Prints, one `NAME=value` per line, the variables the scenario runs
# with; the tree path is on the line `TREE=<path>`.
#
# The runtime switches the stub `docker` reads:
#   STUB_DOCKER_PS      space-joined list of running container names (empty = nothing running)
#   STUB_DOCKER_FILES   space-joined paths `docker exec … test -f <path>` answers yes for
#   STUB_DOCKER_TOOLS   space-joined tool names `docker exec … sh -lc 'command -v <tool>'` answers for
#   STUB_DOCKER_PROBES  comma-joined probe commands whose `sh -lc` string answers 0
# `STUB_ADMIN_CONTAINER` is the `CMS_ADMIN_CONTAINER` override the row runs with. `STUB_ENV` is a
# space-joined list of `NAME=value` assignments the row inherits (the `env-wins` value a `.env` has
# to beat). `CMS_SANDBOX_STUB_PATH` replaces `$tree/bin:$PATH` with the tree's `minbin` (+ `bin`),
# so the box's own `docker`, `pnpm`, `bun` and `npx` are never the answer.
#
# The `owner-url` scenarios: container, host, host-ip, bad-mode, env-file, env-wins.
# The `admin-container` scenarios: nothing-up, a-up, b-up, both-up, override, no-docker.
# The `resolve` scenarios: container-app, container-repo, container-none, host-local, host-path,
# host-runners, host-none.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "tool sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin" "$tree/minbin" "$tree/empty-home"
  # The scripts under test are copied only while they still exist: the class rows were captured from
  # them before the deletion, and the binary is what answers them now.
  for file in __owner_url.sh __admin_container.sh __resolve_tool.sh; do
    [[ -f "$ROOT/scripts/$file" ]] || continue
    cp "$ROOT/scripts/$file" "$tree/scripts/"
  done
  if [[ -f "$ROOT/scripts/__lib/common.sh" ]]; then cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"; fi
  install_docker_stub
  install_timeout_stub
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

# The stub `docker`: its first line is the real binary's path, so a Rust probe records the same
# `docker ps …` argv the shell's did, and the answers come from the STUB_DOCKER_* switches.
install_docker_stub() {
  {
    printf '#!/usr/bin/env bash\n'
    cat <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'docker %s\n' "$*" >>"$log"
has_word() { # has_word <list> <word>: the word is one space-separated field of the list
  local item
  for item in $1; do
    [[ "$item" == "$2" ]] && return 0
  done
  return 1
}
case "${1:-}" in
  ps)
    [[ -z "${STUB_DOCKER_PS:-}" ]] || printf '%s\n' $STUB_DOCKER_PS
    exit 0
    ;;
  exec)
    shift
    container="${1:-}"
    shift || true
    if [[ "${1:-}" == "test" && "${2:-}" == "-f" ]]; then
      has_word "${STUB_DOCKER_FILES:-}" "$3" && exit 0
      exit 1
    fi
    if [[ "${1:-}" == "sh" && "${2:-}" == "-lc" ]]; then
      script="${3:-}"
      case "$script" in
        "command -v "*)
          has_word "${STUB_DOCKER_TOOLS:-}" "${script#command -v }" && { printf '/usr/local/bin/%s\n' "${script#command -v }"; exit 0; }
          exit 1
          ;;
        *)
          IFS=',' read -r -a needles <<<"${STUB_DOCKER_PROBES:-}"
          for needle in "${needles[@]}"; do
            [[ -n "$needle" && "$script" == *"$needle"* ]] && exit 0
          done
          exit 1
          ;;
      esac
    fi
    exit 1
    ;;
esac
exit 1
STUB
  } >"$tree/bin/docker"
  chmod +x "$tree/bin/docker"
}

# `timeout <budget> <command…>`: records the argv on `STUB_LOG`, then runs the command from PATH
# (a `docker` probe reaches the stub above; a host runner reaches its stub or the real binary).
install_timeout_stub() {
  {
    printf '#!/usr/bin/env bash\n'
    cat <<'STUB'
log="${STUB_LOG:-/dev/null}"
budget="${1:-}"
shift || true
printf 'timeout %s %s\n' "$budget" "$*" >>"$log"
[[ "$#" -gt 0 ]] || exit 125
exec "$@"
STUB
  } >"$tree/bin/timeout"
  chmod +x "$tree/bin/timeout"
}

# A minimal PATH holding the coreutils the scripts' own prologue needs but no `docker` (nor any
# host runner), so a `command -v docker` on this side answers nothing.
install_minbin() {
  local tool path
  for tool in bash sh dirname basename pwd cat grep sed tr head tail env printf test readlink; do
    path="$(command -v "$tool" 2>/dev/null || true)"
    [[ -n "$path" ]] || continue
    ln -sf "$path" "$tree/minbin/$tool"
  done
  # The host probe's `timeout` is the tree's stub, so a probe that reaches a host runner records
  # the same argv the shell's `timeout <budget> <cmd> --version` did; `docker` stays absent.
  cp "$tree/bin/timeout" "$tree/minbin/timeout"
}

# A host runner: a stub on `$tree/bin` whose `--version` answers 0, so the host probe accepts it.
host_runner() {
  stub "$tree/bin/$1" <<'STUB'
if [[ "${1:-}" == "--version" ]]; then exit 0; fi
exit 0
STUB
}

# The host panel's layout: `admin-panel/prisma/schema.prisma` (the `prisma` probe's file) and
# `admin-panel/prisma/seed-permissions.ts` (the `tsx` probe's), and optionally the local binary.
host_panel() {
  mkdir -p "$tree/admin-panel/prisma" "$tree/admin-panel/node_modules/.bin"
  printf '// schema placeholder\n' >"$tree/admin-panel/prisma/schema.prisma"
  printf '// seed placeholder\n' >"$tree/admin-panel/prisma/seed-permissions.ts"
  if [[ -n "${1:-}" ]]; then stub "$tree/admin-panel/node_modules/.bin/$1" <<'STUB'
exit 0
STUB
  fi
}

write_env() {
  printf 'POSTGRES_MIGRATE_USER="migrator_from_env"\nADMIN_MIGRATE_PASSWORD="envpass"\nPOSTGRES_DB="envdb"\nDB_BIND_IP="10.20.30.40"\nPOSTGRES_PORT_EXTERNAL="6543"\n' >"$tree/.env"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  printf 'TREE=%s\n' "$tree"
  case "$scenario" in
    container | host | host-ip | bad-mode | env-file | env-wins)
      # The `owner-url` rows need no stub: the script and the binary read `.env` and the environment
      # the same way. `env-file` / `env-wins` carry a `.env`; `env-wins` runs with an inherited value
      # for the same key, so the row shows which source wins.
      if [[ "$scenario" == env-file || "$scenario" == env-wins ]]; then write_env; fi
      if [[ "$scenario" == host-ip ]]; then printf 'STUB_ENV=DB_BIND_IP=203.0.113.10 POSTGRES_PORT_EXTERNAL=6543\n'; fi
      if [[ "$scenario" == env-wins ]]; then printf 'STUB_ENV=POSTGRES_DB=inherited_db POSTGRES_MIGRATE_USER=inherited_user ADMIN_MIGRATE_PASSWORD=inherited_pass\n'; fi
      return 0
      ;;
  esac
  case "$scenario" in
    nothing-up | a-up | b-up | both-up | override | no-docker | container-app | container-repo | container-none | host-local | host-path | host-runners | host-none) ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  install_minbin
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'CMS_SANDBOX_STUB_PATH=%s\n' "$tree/minbin:$tree/bin"
  printf 'CMS_SANDBOX_HOME=%s\n' "$tree/empty-home"
  local ps="" files="" tools="" probes=""
  case "$scenario" in
    a-up) ps="cms-admin-panel-next" ;;
    b-up) ps="cms-admin-panel-next-b" ;;
    both-up) ps="cms-admin-panel-next cms-admin-panel-next-b" ;;
    override) printf 'STUB_ADMIN_CONTAINER=weird-name\n' ;;
    no-docker)
      # `docker` is not on this PATH: the tree's stub stays out of it, and the box's `/usr/bin` is
      # not on it either because the PATH is exactly the tree's `minbin` + `bin` minus docker.
      ;;
    container-app)
      ps="cms-admin-panel-next"
      files="/app/prisma/schema.prisma /app/prisma/seed-permissions.ts"
      probes="/app/node_modules/.bin/prisma --version,/app/node_modules/.bin/tsx --version"
      ;;
    container-repo)
      ps="cms-admin-panel-next"
      files=""
      probes="/repo-root/admin-panel/node_modules/.bin/prisma --version,/repo-root/admin-panel/node_modules/.bin/tsx --version"
      ;;
    container-none)
      ps="cms-admin-panel-next"
      ;;
    host-local)
      host_panel prisma
      host_panel tsx
      ;;
    host-path)
      host_panel ''
      host_runner prisma
      host_runner tsx
      ;;
    host-runners)
      host_panel ''
      host_runner pnpm
      host_runner bun
      host_runner npx
      ;;
    host-none)
      host_panel ''
      ;;
  esac
  if [[ "$scenario" == no-docker ]]; then
    # The tree's `bin` holds the `docker` stub; without it there is no `docker` on PATH. Put the
    # minbin path first and the box's own `/usr/bin` last so `command -v docker` still finds the
    # box's real docker unless the scenario says otherwise; for a tool-less `no-docker` row the
    # caller needs `docker` absent, so the PATH is the tree's minbin only.
    printf 'CMS_SANDBOX_STUB_PATH=%s\n' "$tree/minbin"
  fi
  printf 'STUB_DOCKER_PS=%s\n' "$ps"
  printf 'STUB_DOCKER_FILES=%s\n' "$files"
  printf 'STUB_DOCKER_TOOLS=%s\n' "$tools"
  printf 'STUB_DOCKER_PROBES=%s\n' "$probes"
}

main "$@"
