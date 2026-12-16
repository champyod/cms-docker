#!/usr/bin/env bash
# tests/test_status_rust.sh — pin the live service dashboard `./cms status` (now Rust `cms-status`):
# every captured row replays the binary against the stub docker in the class's sandbox and compares
# stdout, stderr, exit and the stub's argv log with the script's captured answer, and the `./cms
# status` shim is run in a throwaway tree with the debug build linked where the shim resolves it.
# WHY sandbox trees: a real status run talks to the host daemon, so every row uses the stub docker.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly STATUS_BIN="${REPO_ROOT}/backend/target/debug/cms-status"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/status/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/status-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/status-class"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$STATUS_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$STATUS_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-status ) || exit 1
  [[ -x "$STATUS_BIN" ]] || { printf 'FAIL: %s was not built\n' "$STATUS_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG|STUB_STATUS_LIST|STUB_STATUS_PS_FAIL) ROW_EXTRA+=("$key=$value") ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" code failed=0
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_TREE/bin:$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" \
      "${ROW_EXTRA[@]}" "$STATUS_BIN"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  if [[ -f "$ROW_TREE/order" ]]; then sed -e "s#$ROW_TREE#<tree>#g" "$ROW_TREE/order" >"$SB/order.n"; else : >"$SB/order.n"; fi
  cmp -s "$CAPTURES/$name/order" "$SB/order.n" || { no "$name: order differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "$name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "$name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "$name: exit $code, stdout, stderr and order equal the shell's"
}

# The shim: a throwaway tree holding a copy of `./cms` with the repo's debug build linked where the
# shim resolves it, so `./cms status` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" code failed=0
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env PATH="$ROW_TREE/bin:$PATH" "${ROW_EXTRA[@]}" ./cms status
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms status answers like the shell (exit $code)"
}

ensure_binary

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ _; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}"
done <"$CASES"

printf '\nthe ./cms shim routes status to the Rust binary\n'
check_shim status-all all
check_shim status-none none

printf '\nthe retired script no longer exists\n'
if [[ ! -e "${REPO_ROOT}/scripts/__status.sh" ]]; then
  ok "scripts/__status.sh is gone"
else
  no "scripts/__status.sh is still present"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
