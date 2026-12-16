#!/usr/bin/env bash
# The `config` class's sandbox tree: a throwaway copy of the tree `config sync` reads and rewrites —
# the scripts it sources, the library, `config.toml.example`, the cms.toml samples, the panel limits
# module, and one corpus fixture (`verify/config/cases/<scenario>/config.toml` with its optional
# `env.*` seed) — plus stub `docker`, `openssl` and `bun` on PATH.
#
# Usage: sandbox.sh <scenario>, one of dry-run, dry-run-secrets, boot, broken-inject.
# Prints, one `NAME=value` per line, the variables the scenario runs with; the tree path is on the
# line `TREE=<path>`.
#
# `dry-run` and `dry-run-secrets` pin `CMS_STUB_DIR` to a fresh counter directory inside the tree,
# so the stub `openssl` answers the same secrets on the capture side and the check side. `boot` has
# no `config.toml` (the example bootstraps it) and no `admin-panel/.env`. `broken-inject` ships an
# injector that exits 1, so the row sees the `.env` restore.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."
readonly CORPUS="$ROOT/verify/config"

fail() {
  echo "config sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/config" "$tree/admin-panel/src/lib" "$tree/bin" "$tree/.stub"
  # The retired `scripts/__config_sync.sh` is no longer shipped; the sync runs in Rust now, so a
  # missing script is not a sandbox failure — only the files that exist are copied.
  for file in __config_sync.sh __domain_routes.sh __nginx_sse.sh __admin_panel_target.sh; do
    [[ -f "$ROOT/scripts/$file" ]] || continue
    cp "$ROOT/scripts/$file" "$tree/scripts/"
  done
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
  cp "$ROOT/config.toml.example" "$tree/"
  cp "$ROOT/config/cms.sample.toml" "$ROOT/config/cms.ranking.sample.toml" "$tree/config/"
  cp "$ROOT/admin-panel/src/lib/testcase-limits.ts" "$tree/admin-panel/src/lib/"
  cp "$CORPUS/stub/openssl" "$tree/bin/openssl"
  chmod +x "$tree/bin/openssl"
  stub "$tree/bin/docker" <<'STUB'
case "${1:-}" in
  ps) exit 0 ;;
  *) exit 1 ;;
esac
STUB
  stub "$tree/bin/bun" <<'STUB'
exit 1
STUB
  # Empty so the sync's preflight relay answers 0 and prints nothing.
  : >"$tree/scripts/__preflight.sh"
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

seed_case() {
  local name="$1"
  cp "$CORPUS/cases/$name/config.toml" "$tree/config.toml"
  local seed
  for seed in "$CORPUS/cases/$name"/env.*; do
    [[ -e "$seed" ]] || continue
    cp "$seed" "$tree/.${seed##*/}"
  done
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  case "$scenario" in
    dry-run) seed_case base ;;
    dry-run-secrets) seed_case fresh ;;
    boot) rm -f "$tree/admin-panel/.env" ;;
    broken-inject)
      seed_case base
      stub "$tree/scripts/__inject_config.sh" <<'STUB'
exit 1
STUB
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  printf 'TREE=%s\n' "$tree"
  case "$scenario" in
    dry-run | dry-run-secrets) printf 'CMS_STUB_DIR=%s\n' "$tree/.stub" ;;
  esac
}

main "$@"
