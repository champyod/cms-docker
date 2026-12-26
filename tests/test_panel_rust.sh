#!/usr/bin/env bash
# tests/test_panel_rust.sh — pin what `./cms panel` does: the shim routes the verb to the Rust
# `cms-panel`, which answers the argument surface `admin-panel/src/cli/panel.ts` owns (the usage and
# every `cms panel: <message>` refusal) and hands a valid command to `bun src/cli/main.ts` with the
# script's own argv, cwd and exit code. WHY sandbox trees: a valid row must never reach a real
# database, and the stub `bun` records what it was handed instead. WHY the usage diff: the binary
# embeds `panel_usage.txt` and the crate cannot import the TS literal, so the two are compared here.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly PANEL_BIN="${REPO_ROOT}/backend/target/debug/cms-panel"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/panel-class"
readonly CASES="${REPO_ROOT}/verify/control-plane/panel-class-cases.tsv"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/panel/sandbox.sh"
readonly USAGE_FILE="${REPO_ROOT}/backend/crates/cms-cli/src/panel_usage.txt"
readonly PANEL_TS="${REPO_ROOT}/admin-panel/src/cli/panel.ts"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$PANEL_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$PANEL_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-panel ) || exit 1
  [[ -x "$PANEL_BIN" ]] || { printf 'FAIL: %s was not built\n' "$PANEL_BIN" >&2; exit 1; }
}

sandbox_tree() {
  bash "$SANDBOX" "$1" | sed -n 's/^TREE=//p'
}

compare() {
  local name="$1" code="$2" label="$3"
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$label: exit $code, captured $(cat "$CAPTURES/$name/exit")"; return; }
  cmp -s "$SB/stdout" "$CAPTURES/$name/stdout" || { no "$label: stdout differs"; return; }
  cmp -s "$SB/stderr" "$CAPTURES/$name/stderr" || { no "$label: stderr differs"; return; }
  if grep -q 'Error: command exited with status' "$SB/stderr"; then
    no "$label: the TUI wrapper line appeared"
    return
  fi
  ok "$label: exit $code, stdout and stderr equal the reference"
}

# The binary alone as `class.sh check` runs it: a sandbox tree, the scenario's switches, CMS_REPO_ROOT
# pinned to the tree.
check_binary() {
  local name="$1" scenario="$2" label="$3" tree code
  shift 3
  tree="$(sandbox_tree "$scenario")"
  (
    cd "$tree" || exit 2
    env -u BUN_INSTALL HOME="$tree/empty-home" \
      PATH="$tree/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" STUB_LOG="$tree/order" \
      STUB_CODE="${STUB_CODE:-0}" CMS_REPO_ROOT="$tree" "$PANEL_BIN" "$@"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -i "s#$tree#<tree>#g" "$SB/stdout" "$SB/stderr"
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

# A tree with the sandbox and a copy of the shim, with the repo's debug build linked where the shim
# resolves it (`backend/target/debug/<bin>`), so `./cms panel ...` runs the same binary.
check_shim() {
  local name="$1" scenario="$2" label="$3" tree code
  shift 3
  tree="$(sandbox_tree "$scenario")"
  cp "${REPO_ROOT}/cms" "$tree/cms"
  mkdir -p "$tree/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$tree/backend/target/debug"
  (
    cd "$tree" || exit 2
    env -u BUN_INSTALL HOME="$tree/empty-home" \
      PATH="$tree/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" STUB_LOG="$tree/order" \
      STUB_CODE="${STUB_CODE:-0}" ./cms panel "$@"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -i "s#$tree#<tree>#g" "$SB/stdout" "$SB/stderr"
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

# The usage the binary prints is the TS template literal's value, byte for byte.
check_usage_text() {
  local extracted size
  # From the line that opens the literal to the line that closes it, the backtick escaped as a
  # backslash-backtick is un-escaped the way the template literal's value holds it.
  extracted="$(sed -n '/^export const PANEL_USAGE = /,/^read\.`;$/p' "$PANEL_TS" |
    awk 'NR == 1 { sub(/^[^`]*`/, ""); print; next } { print }' |
    sed -e "s/\\\\\`/\`/g" -e '$ s/`;$//')"
  size="$(wc -c <"$USAGE_FILE" | tr -d ' ')"
  if diff -u <(printf '%s\n' "$extracted") "$USAGE_FILE" >"$SB/usage.diff"; then
    ok "panel_usage.txt equals the PANEL_USAGE template literal in panel.ts ($size bytes)"
  else
    no "panel_usage.txt differs from PANEL_USAGE in panel.ts"
    head -20 "$SB/usage.diff"
  fi
}

# Every row the class captured is the binary's answer too: the class's own list, replayed here so
# this test fails when a row is added to the class and not answered.
check_rows_by_binary() {
  local leaf row env args
  while IFS=$'\t' read -r leaf row _ env _ args; do
    [[ "$leaf" == "leaf" ]] && continue
    [[ "$leaf" == "panel-rebased" ]] || continue
    read -r -a argv <<<"${args:-}"
    check_binary "$row" "${env#stub-}" "$row answers in Rust" "${argv[@]}"
  done <"$CASES"
}

ensure_binary
check_usage_text
check_rows_by_binary
check_shim panel-help bun-ok "cms panel --help routes to Rust" --help
check_shim panel-unknown-area bun-ok "cms panel <unknown area> refuses in Rust" nope x
check_shim panel-help-short bun-ok "cms panel -h routes to Rust" -h
STUB_CODE=0 check_shim panel-bind-handoff bun-ok "cms panel registry bind hands off through Rust" registry bind cms-proxy-1 --contest 9
STUB_CODE=7 check_shim panel-handoff-exit7 bun-exit7 "cms panel propagates the entry's exit code" registry service remove 7
check_shim panel-nobun-bind no-bun "cms panel refuses without bun in the script's words" registry bind cms-proxy-1 --contest 9
check_shim panel-noentry-bind entry-missing "cms panel refuses without the entry in the script's words" registry bind cms-proxy-1 --contest 9
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
