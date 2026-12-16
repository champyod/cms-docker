#!/usr/bin/env bash
# tests/test_config_sync_rust.sh — pin what `./cms config sync` does: the shim routes the verb to the
# Rust `cms-config`, which runs the whole flow itself (the TUI wrapper line never appears) and
# answers byte for byte like `scripts/__config_sync.sh` did. WHY throwaway trees: the verb rewrites
# `.env`, config.toml and config/, so no row may run in this checkout; the trees are the `config`
# class's sandbox scenarios and the captures are that class's shell answers.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly CONFIG_BIN="${REPO_ROOT}/backend/target/debug/cms-config"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/config-class"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/config/sandbox.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$CONFIG_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-config" "${REPO_ROOT}/backend/crates/cms-cli" \
      -name '*.rs' -newer "$CONFIG_BIN" -print -quit 2>/dev/null)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-config ) || exit 1
  [[ -x "$CONFIG_BIN" ]] || { printf 'FAIL: %s was not built\n' "$CONFIG_BIN" >&2; exit 1; }
}

sb_tree() {
  bash "$SANDBOX" "$1" | sed -n 's/^TREE=//p'
}

compare() {
  local name="$1" code="$2" label="$3"
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] ||
    { no "$label: exit $code, captured $(cat "$CAPTURES/$name/exit")"; return; }
  cmp -s "$SB/stdout" "$CAPTURES/$name/stdout" || { no "$label: stdout differs"; return; }
  cmp -s "$SB/stderr" "$CAPTURES/$name/stderr" || { no "$label: stderr differs"; return; }
  if grep -q 'Error: command exited with status' "$SB/stderr"; then
    no "$label: the TUI wrapper line appeared"
    return
  fi
  ok "$label: exit $code, stdout and stderr equal the shell's"
}

# The class row: the binary alone as `class.sh check` runs it, CMS_REPO_ROOT pinned to the tree.
check_binary() {
  local name="$1" scenario="$2" label="$3" tree code
  shift 3
  tree="$(sb_tree "$scenario")"
  (
    cd "$tree" || exit 2
    PATH="$tree/bin:$PATH" CMS_STUB_DIR="$tree/.stub" CMS_REPO_ROOT="$tree" "$CONFIG_BIN" "$@"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

# The shim's own route: `./cms config sync <args>` as the operator types it, in a throwaway tree
# whose `cms` is a copy of the repo's shim, with the tree's stubs first on PATH. The shim resolves
# the binary relative to `backend/`, so the tree gets a link to the repo's debug build.
check_shim() {
  local name="$1" scenario="$2" label="$3" tree code
  shift 3
  tree="$(sb_tree "$scenario")"
  cp "${REPO_ROOT}/cms" "$tree/cms"
  mkdir -p "$tree/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$tree/backend/target/debug"
  (
    cd "$tree" || exit 2
    PATH="$tree/bin:$PATH" CMS_STUB_DIR="$tree/.stub" ./cms config sync "$@"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

# A tree with no scripts/__config_sync.sh at all: the Rust flow must answer without it, which is
# what proves the script is no longer the one running.
check_no_script() {
  local tree code
  tree="$(sb_tree dry-run)"
  rm -f "$tree/scripts/__config_sync.sh"
  (
    cd "$tree" || exit 2
    PATH="$tree/bin:$PATH" CMS_REPO_ROOT="$tree" "$CONFIG_BIN" --dry-run --no-secrets
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  rm -rf "$tree"
  compare config-sync-dry-run "$code" "cms config sync answers with no script in the tree"
}

ensure_binary
check_binary config-sync-dry-run dry-run "cms-config --dry-run --no-secrets answers in Rust" --dry-run --no-secrets
check_binary config-sync-dry-run-secrets dry-run-secrets "cms-config --dry-run generates secrets in Rust" --dry-run
check_binary config-sync-unknown-flag dry-run "cms-config --nope refuses in Rust" --nope
check_binary config-sync-boot boot "cms-config bootstraps config.toml in Rust" --dry-run --no-secrets
check_binary config-sync-broken-inject broken-inject "cms-config restores .env on a failed injection" --no-secrets
check_no_script
check_shim config-sync-dry-run dry-run "cms config sync --dry-run --no-secrets routes to Rust" --dry-run --no-secrets
check_shim config-sync-unknown-flag dry-run "cms config sync --nope refuses in Rust" --nope
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
