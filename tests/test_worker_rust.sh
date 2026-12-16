#!/usr/bin/env bash
# tests/test_worker_rust.sh — pin `./cms worker` (now Rust `cms-worker`): every captured row replays
# the binary against the class's sandbox stubs and compares stdout, stderr, exit and the stubs' argv
# log with the script's captured answer; the `./cms worker` shim is run in a throwaway tree with the
# debug build linked where the shim resolves it; the relay to `scripts/__worker_tui.sh` for the
# mutating sub-verbs is pinned (its exit code and the script's own bytes); the TUI catalog's
# `WorkerList` / `WorkerEdit` rows name the operator-facing verbs; and the script stays in the tree
# until the relay leaves land.
# WHY sandbox trees: real docker or the box's hostname would make the status cell and the scope
# column depend on the host, so every row runs on the class's stub PATH.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly WK_BIN="${REPO_ROOT}/backend/target/debug/cms-worker"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/worker/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/worker-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/worker-class"
readonly SCRIPT="${REPO_ROOT}/scripts/__worker_tui.sh"
readonly TABLE="${REPO_ROOT}/tools/cms-tui/src/core/catalog/table_fleet.rs"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

ensure_binary() {
  if [[ -x "$WK_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$WK_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-worker ) || exit 1
  [[ -x "$WK_BIN" ]] || { printf 'FAIL: %s was not built\n' "$WK_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them, with the `STUB_WORKER_*` pair `row_command` passes to a row.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  ROW_PATH=""
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_WORKER_STATES|STUB_WORKER_HEALTH) ROW_EXTRA+=("$key=$value") ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
  ROW_PATH="$ROW_TREE/bin:$PATH"
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" \
      "${ROW_EXTRA[@]}" "$WK_BIN" "${argv[@]}"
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
# shim resolves it, so `./cms worker …` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" "${ROW_EXTRA[@]}" ./cms worker "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms worker answers like the shell (exit $code)"
}

# A relayed mutating sub-verb is the script's: the binary hands `deploy` with no `.env` to
# scripts/__worker_tui.sh, whose own `require_env_files` prints the refusal and exits 1.
check_relay_deploy() {
  sandbox_env no-env-deploy
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" "$WK_BIN" deploy
  ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/worker-deploy-no-env/stderr" "$SB/stderr.n" || { no "relay deploy: stderr differs"; }
  [[ "$code" == "1" ]] || { no "relay deploy: exit $code, want 1"; return; }
  ok "relay deploy: the script's own .env refusal, exit 1"
  rm -rf "$ROW_TREE"
}

# The status cells the script paints: healthy/none UP (green), starting (yellow), unhealthy and
# exited/dead (red), absent (dim), any other state word verbatim (yellow).
check_status_cells() {
  local tree failed=0
  sandbox_env fleet
  tree="$ROW_TREE"
  (
    cd "$tree" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" "$WK_BIN" list
  ) >"$SB/list.out" 2>/dev/null
  grep -qF "$(printf '\033[32m● UP\033[0m')" "$SB/list.out" || { no "fleet: the healthy shard 0 is a green UP cell"; failed=1; }
  grep -qF "$(printf '\033[31m▲ UNHEALTHY\033[0m')" "$SB/list.out" || { no "fleet: the unhealthy shard 1 is a red UNHEALTHY cell"; failed=1; }
  grep -qF "$(printf '\033[33m◐ STARTING\033[0m')" "$SB/list.out" || { no "fleet: the starting shard 3 is a yellow STARTING cell"; failed=1; }
  grep -qF '1G         1.5    ' "$SB/list.out" || { no "fleet: the shard 0 memory override and worker-wide cpu default"; failed=1; }
  grep -qF '768M       2      ' "$SB/list.out" || { no "fleet: the worker-wide memory default and shard 1 cpu override"; failed=1; }
  [[ "$failed" -eq 0 ]] && ok "fleet: cells, scope and limits are the script's own"
  rm -rf "$tree"
  sandbox_env fleet-unknown
  tree="$ROW_TREE"
  (
    cd "$tree" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" "$WK_BIN" list
  ) >"$SB/unknown.out" 2>/dev/null
  if grep -qF "$(printf '\033[33m◐ paused\033[0m')" "$SB/unknown.out" && grep -qF "$(printf '\033[31m▲ EXITED\033[0m')" "$SB/unknown.out"; then
    ok "unknown state: a paused container prints its state word verbatim"
  else
    no "unknown state: paused word or exited cell differs"
  fi
  rm -rf "$tree"
}

# The TUI catalog rows: `WorkerList` names the operator-facing verb `worker list` (the shim guard
# routes it to cms-worker) and `WorkerEdit` names `worker` (a bare word: the TUI/refusal path), while
# deploy, stop and attach keep the script target until their own leaves.
check_catalog() {
  if grep -q 'VERB_WORKER_LIST: &str = "worker list"' "${REPO_ROOT}/tools/cms-tui/src/core/catalog/mod.rs" &&
    awk '/key: DispatchKey::WorkerList/{f=1} f && /DispatchTarget::Verb\(VERB_WORKER_LIST\)/{print; exit}' "$TABLE" | grep -q .; then
    ok "catalog: WorkerList is Verb(\"worker list\")"
  else
    no "catalog: WorkerList does not name the worker list verb"
  fi
  if awk '/key: DispatchKey::WorkerEdit/{f=1} f && /DispatchTarget::Verb\(VERB_WORKER\)/{print; exit}' "$TABLE" | grep -q .; then
    ok "catalog: WorkerEdit is Verb(\"worker\")"
  else
    no "catalog: WorkerEdit does not name the bare worker verb"
  fi
  if awk '/key: DispatchKey::WorkerDeploy/{f=1} f && /DispatchTarget::Script\(SCRIPT_WORKER_TUI\)/{print; exit}' "$TABLE" | grep -q .; then
    ok "catalog: WorkerDeploy still targets scripts/__worker_tui.sh"
  else
    no "catalog: WorkerDeploy no longer targets the script"
  fi
}

ensure_binary
SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}" "${args:-}"
done <"$CASES"

printf '\nthe ./cms shim routes worker to the Rust binary\n'
check_shim worker-list-mixed fleet "list"
check_shim worker-list-drift drift "list"
check_shim worker-list-no-env no-env-ci "list"
check_shim worker-unknown-verb usage "nope"
check_shim worker-tui-non-tty usage ""

printf '\nthe status cells, the relay and the catalog\n'
check_status_cells
check_relay_deploy
check_catalog

printf '\nthe script stays until the relay leaves land\n'
if [[ -f "$SCRIPT" ]]; then
  ok "scripts/__worker_tui.sh is still present (relay target)"
else
  no "scripts/__worker_tui.sh is gone while the relay still needs it"
fi
if grep -v '^[[:space:]]*//' "${REPO_ROOT}/backend/crates/cms-cli/src/worker.rs" | grep -q '__worker_tui\.sh\|WORKER_SCRIPT'; then
  ok "worker.rs names the relay script in code"
else
  no "worker.rs no longer names the relay script"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
