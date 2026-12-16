#!/usr/bin/env bash
# tests/test_monitor_rust.sh — pin `./cms monitor` (now Rust `cms-monitor`): every captured row
# replays the binary against the class's sandbox and compares stdout, stderr, exit and the stubs'
# argv log with the script's captured answer; the `./cms monitor` shim is run in a throwaway tree
# with the debug build linked where the shim resolves it; the relay every valid invocation takes is
# pinned against a stub `scripts/__monitor.sh` that logs its argv and exits a chosen code (the real
# script's `check_once` would read host metrics and post to Discord, so it is never run here); the
# usage is answered with no script in the tree; the TUI catalog's `Monitor` row names the verb; and
# the script stays in the tree until the relay leaves land.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly MON_BIN="${REPO_ROOT}/backend/target/debug/cms-monitor"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/monitor/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/monitor-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/monitor-class"
readonly SCRIPT="${REPO_ROOT}/scripts/__monitor.sh"
readonly TABLE="${REPO_ROOT}/tools/cms-tui/src/core/catalog/table.rs"
readonly MOD_RS="${REPO_ROOT}/tools/cms-tui/src/core/catalog/mod.rs"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

ensure_binary() {
  if [[ -x "$MON_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$MON_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-monitor ) || exit 1
  [[ -x "$MON_BIN" ]] || { printf 'FAIL: %s was not built\n' "$MON_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them.
sandbox_env() {
  local scenario="${1:-usage}" key value
  ROW_TREE=""
  ROW_EXTRA=()
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG) ROW_EXTRA+=("STUB_LOG=$value") ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" args="$2" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env usage
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_TREE/bin:$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" \
      "${ROW_EXTRA[@]}" "$MON_BIN" "${argv[@]}"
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
  [[ "$failed" -eq 0 ]] && ok "$name: exit $code, stdout and stderr equal the shell's"
}

# The shim: a throwaway tree holding a copy of `./cms` with the repo's debug build linked where the
# shim resolves it, so `./cms monitor …` runs the same binary the rows above ran.
check_shim() {
  local name="$1" args="$2" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env usage
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_TREE/bin:$PATH" HOME="${HOME:-/tmp}" ./cms monitor "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms monitor answers like the shell (exit $code)"
}

# A throwaway tree with a stub `scripts/__monitor.sh` that logs each argv word between <…> and exits
# with RELAY_CODE (default 3): the relay must hand it the operator's words unchanged and return its
# exit code.
make_relay_tree() {
  local code="${1:-3}"
  sandbox_env usage
  RELAY_TREE="$ROW_TREE"
  cat >"$RELAY_TREE/scripts/__monitor.sh" <<STUB
#!/usr/bin/env bash
if (( \$# > 0 )); then printf '<%s>\n' "\$@" >"\${RELAY_LOG:-/dev/null}"; else : >"\${RELAY_LOG:-/dev/null}"; fi
echo "stub monitor ran"
exit ${code}
STUB
  RELAY_LOG="$RELAY_TREE/relay.log"
}

# Run the binary (or the shim) in the relay tree and compare the stub's argv log and the exit code.
check_relay() { # check_relay <label> <expected-exit> <expected-argv-lines> <via-shim:yes|no> <args...>
  local label="$1" want_code="$2" want_argv="$3" via_shim="$4"
  shift 4
  local code
  if [[ "$via_shim" == yes ]]; then
    cp "${REPO_ROOT}/cms" "$RELAY_TREE/cms"
    mkdir -p "$RELAY_TREE/backend/target"
    ln -s "${REPO_ROOT}/backend/target/debug" "$RELAY_TREE/backend/target/debug"
    ( cd "$RELAY_TREE" && env -i PATH="$RELAY_TREE/bin:$PATH" HOME="${HOME:-/tmp}" RELAY_LOG="$RELAY_LOG" ./cms monitor "$@" ) >"$SB/relay.out" 2>"$SB/relay.err"
    code=$?
    rm -rf "$RELAY_TREE/backend" "$RELAY_TREE/cms"
  else
    ( cd "$RELAY_TREE" && env -i PATH="$RELAY_TREE/bin:$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$RELAY_TREE" RELAY_LOG="$RELAY_LOG" "$MON_BIN" "$@" ) >"$SB/relay.out" 2>"$SB/relay.err"
    code=$?
  fi
  local got_argv=""
  [[ -f "$RELAY_LOG" ]] && got_argv="$(cat "$RELAY_LOG")"
  if [[ "$got_argv" != "$want_argv" ]]; then
    no "$label: relayed argv differs: got [$(tr '\n' ' ' <<<"$got_argv")], want [$(tr '\n' ' ' <<<"$want_argv")]"
    return
  fi
  if [[ "$code" != "$want_code" ]]; then
    no "$label: exit $code, want $want_code"
    return
  fi
  if ! grep -q 'stub monitor ran' "$SB/relay.out"; then
    no "$label: the stub's own stdout did not reach the operator"
    return
  fi
  ok "$label: relayed the operator's argv unchanged and returned the stub's exit $code"
  rm -f "$RELAY_LOG"
}

check_relay_rows() {
  make_relay_tree 3
  check_relay "relay bare: no flags" 3 "" no
  check_relay "relay -i 5" 3 "<-i>
<5>" no -i 5
  check_relay "relay -i5" 3 "<-i5>" no -i5
  check_relay "relay -d" 3 "<-d>" no -d
  check_relay "relay -di 5" 3 "<-di>
<5>" no -di 5
  check_relay "relay -d after a valid option is the script's" 3 "<-i>
<-d>" no -i -d
  check_relay "relay non-option stops the parse" 3 "<extra>
<-z>" no extra -z
  check_relay "relay -- stops the parse" 3 "<-->
<-z>" no -- -z
  check_relay "relay through the shim" 3 "<-d>
<-i>
<5>" yes -d -i 5
  rm -rf "$RELAY_TREE"
  make_relay_tree 7
  check_relay "relay returns the script's exit code 7" 7 "<-d>" no -d
  rm -rf "$RELAY_TREE"
}

# With no script in the tree the usage still answers in Rust: the refusal never needs the relay.
check_no_script() {
  local tree code
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts"
  ( cd "$tree" && env -i PATH="/usr/bin:/bin" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "$MON_BIN" -h ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  rm -rf "$tree"
  if [[ "$code" == "$(cat "$CAPTURES/monitor-help/exit")" ]] &&
    cmp -s "$SB/stdout" "$CAPTURES/monitor-help/stdout" && cmp -s "$SB/stderr" "$CAPTURES/monitor-help/stderr"; then
    ok "no script in the tree: -h is answered in Rust (exit $code)"
  else
    no "no script in the tree: -h differs from the usage capture (exit $code)"
  fi
}

# The TUI catalog row: `Monitor` names the operator-facing verb `monitor` (the shim guard routes it
# to cms-monitor), never the script the relay still names.
check_catalog() {
  if grep -q 'VERB_MONITOR: &str = "monitor"' "$MOD_RS" &&
    awk '/key: DispatchKey::Monitor/{f=1} f && /DispatchTarget::Verb\(VERB_MONITOR\)/{print; exit}' "$TABLE" | grep -q .; then
    ok "catalog: Monitor is Verb(\"monitor\")"
  else
    no "catalog: Monitor does not name the monitor verb"
  fi
  if grep -q 'SCRIPT_MONITOR' "$MOD_RS" "$TABLE"; then
    no "catalog: SCRIPT_MONITOR is still referenced"
  else
    ok "catalog: SCRIPT_MONITOR is gone"
  fi
}

# The script stays as the relay target until the monitor body and its daemon loop are ported.
check_script_stays() {
  if [[ -f "$SCRIPT" ]]; then
    ok "scripts/__monitor.sh is still present (relay target)"
  else
    no "scripts/__monitor.sh is gone while the relay still needs it"
  fi
  if grep -v '^[[:space:]]*//' "${REPO_ROOT}/backend/crates/cms-cli/src/monitor.rs" | grep -q '__monitor\.sh\|MONITOR_SCRIPT'; then
    ok "monitor.rs names the relay script in code"
  else
    no "monitor.rs no longer names the relay script"
  fi
}

ensure_binary
SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ _ _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${args:-}"
done <"$CASES"

printf '\nthe ./cms shim routes monitor to the Rust binary\n'
check_shim monitor-help "-h"
check_shim monitor-unknown-option "-z"
check_shim monitor-missing-interval "-i"
check_shim monitor-long-option "--help"

printf '\nthe relay hands every valid shape to scripts/__monitor.sh\n'
check_relay_rows
check_no_script
check_catalog
check_script_stays

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
