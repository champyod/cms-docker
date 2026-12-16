#!/usr/bin/env bash
# The `monitor` class's sandbox tree: a throwaway copy of `scripts/__monitor.sh` and its `__lib`
# while the script still exists (the reference the captures are taken from, and the relay target
# `cms-monitor` hands every valid invocation to), and a stub `docker` on PATH so no row can reach
# the box's real daemon. Only the refusal shapes are captured — an invocation the script accepts
# would run `check_once` against the host — so the stub logs its argv to `STUB_LOG` and exits 1:
# the refusal rows' `order` stays empty, which pins that the answer came before any work.
#
# Usage: sandbox.sh <scenario>. Prints, one `NAME=value` per line, the variables the scenario runs
# with; the tree path is on the line `TREE=<path>`.
#
# Scenario fixtures: `usage` (the throwaway tree for the usage and refusal rows).

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "monitor sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin"
  if [[ -f "$ROOT/scripts/__monitor.sh" ]]; then cp "$ROOT/scripts/__monitor.sh" "$tree/scripts/"; fi
  if [[ -f "$ROOT/scripts/__lib/common.sh" ]]; then cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"; fi
  install_docker_stub
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

# Every docker subcommand refuses and records its argv: a refusal row must never reach one, and the
# `order` comparison fails loudly if it does.
install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'docker %s\n' "$*" >>"$log"
echo "docker stub: refused $*" >&2
exit 1
STUB
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  case "$scenario" in
    usage)
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  print_env
  return 0
}

main "$@"
