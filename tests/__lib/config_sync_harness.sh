#!/usr/bin/env bash
# tests/__lib/config_sync_harness.sh — how a suite runs the config sync against a throwaway tree.
#
# WHY the binary and not the shim: `./cms config sync` only routes to `backend/target/debug/cms-config`
# after `rust_bin` has located or built it, and a sandbox tree has no backend/ of its own. Building
# once here, before the sandbox drops to a stripped PATH, keeps every suite on the same binary the
# `config` class captures were taken against. Not a suite on its own.

set -u

REPO_ROOT="${REPO_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)}"
CONFIG_SYNC_BIN="${CONFIG_SYNC_BIN:-${REPO_ROOT}/backend/target/debug/cms-config}"

# Resolves once to the debug binary the Rust config sync lives in; a tree with no backend/ has
# nothing to build and the suite fails here rather than on a missing command later.
config_sync_binary() {
  local newer
  newer="$(find "${REPO_ROOT}/backend/crates/cms-config" "${REPO_ROOT}/backend/crates/cms-cli" \
    -name '*.rs' -newer "$CONFIG_SYNC_BIN" -print -quit 2>/dev/null || true)"
  if [[ -x "$CONFIG_SYNC_BIN" && -z "$newer" ]]; then
    printf '%s' "$CONFIG_SYNC_BIN"
    return 0
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    printf 'config sync harness: cargo not found and %s is missing or stale\n' "$CONFIG_SYNC_BIN" >&2
    return 1
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-config ) || return 1
  [[ -x "$CONFIG_SYNC_BIN" ]] || {
    printf 'config sync harness: %s was not built\n' "$CONFIG_SYNC_BIN" >&2
    return 1
  }
  printf '%s' "$CONFIG_SYNC_BIN"
}

# run_config_sync <tree> [args...] — runs the Rust sync against <tree> as its repo root, the way
# `./cms config sync` does (the shim pins CMS_REPO_ROOT to its own directory). The caller owns
# PATH, so a stub docker/openssl/bun in the tree stays first.
run_config_sync() {
  local tree="$1"
  shift
  local bin
  bin="$(config_sync_binary)" || return 1
  ( cd "$tree" && CMS_REPO_ROOT="$tree" "$bin" "$@" )
}
