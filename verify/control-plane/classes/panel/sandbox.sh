#!/usr/bin/env bash
# The `panel` class's sandbox tree: a throwaway copy of the panel package's entry file, the shared
# library (for the capture side's reference script when it still exists), and stub `bun` and `bunno`
# on PATH, so a row's answer cannot depend on whether this checkout has bun, node_modules or a database.
#
# Usage: sandbox.sh <scenario>, one of no-bun, entry-missing, bun-ok, bun-exit7, bun-fail. Prints,
# one `NAME=value` per line, the variables the scenario runs with; the tree path is on the line
# `TREE=<path>`.
#
# The stub `bun` records its cwd and argv on `STUB_LOG` and exits `1` on `bun-fail` (to prove the
# hand-off's stderr and exit code), `7` on `bun-exit7`, and 0 otherwise. `no-bun` leaves the stub out
# of `bin/` and pins `HOME`/`BUN_INSTALL` at an empty directory, so `resolve_bun` finds nothing even
# on a box with bun in `~/.bun/bin`. `entry-missing` removes `admin-panel/src/cli/main.ts`.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "panel sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/bin" "$tree/admin-panel/src/cli" "$tree/empty-home"
  [[ ! -f "$ROOT/scripts/__panel_action.sh" ]] || cp "$ROOT/scripts/__panel_action.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
  # A minimal entry: its presence is all the script checks; the stub `bun` never reads it.
  printf '// entry placeholder\n' >"$tree/admin-panel/src/cli/main.ts"
  stub "$tree/bin/bun" <<'STUB'
printf 'cwd=%s args=%s\n' "$PWD" "$*" >>"${STUB_LOG:-/dev/null}"
exit "${STUB_CODE:-0}"
STUB
  # A second name so a row can put the stub's bin first and still tell whether bun resolved.
  stub "$tree/bin/bunno" <<'STUB'
exit 0
STUB
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  printf 'TREE=%s\n' "$tree"
  case "$scenario" in
    no-bun)
      # No stub `bun` on PATH and the engine pins HOME at the empty directory and unsets BUN_INSTALL,
      # so `resolve_bun` finds nothing on a box where bun is installed.
      rm -f "$tree/bin/bun" "$tree/bin/bunno"
      printf 'STUB_LOG=\nCMS_SANDBOX_NO_BUN=yes\n'
      ;;
    entry-missing)
      # The stub `bun` stays on PATH (bun is present, the entry is not) under the same guard, so the
      # answer is the entry refusal and never the box's own bun.
      rm -f "$tree/admin-panel/src/cli/main.ts"
      printf 'STUB_LOG=\nCMS_SANDBOX_NO_BUN=yes\n'
      ;;
    bun-ok) printf 'STUB_LOG=%s\nSTUB_CODE=0\nCMS_SANDBOX_NO_BUN=yes\n' "$tree/order" ;;
    bun-exit7) printf 'STUB_LOG=%s\nSTUB_CODE=7\nCMS_SANDBOX_NO_BUN=yes\n' "$tree/order" ;;
    bun-fail) printf 'STUB_LOG=%s\nSTUB_CODE=1\nCMS_SANDBOX_NO_BUN=yes\n' "$tree/order" ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
