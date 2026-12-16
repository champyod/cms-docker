#!/usr/bin/env bash
# tests/test_proxy_reload_rust.sh — pin `./cms domain-proxy-reload` (now Rust `cms-proxy-reload`,
# `scripts/__domain_proxy_reload.sh` deleted behind a ledger row): every captured row replays the
# binary in the class sandbox and compares stdout, stderr, exit and the stubs' argv log with the
# shell's captured answer; the `./cms domain-proxy-reload` shim is run in a throwaway tree with the
# debug build linked where the shim resolves it; the answer needs no script in the tree; the script
# is gone and its ledger row names the class; the three callers (Makefile, TUI, admin-panel deploy
# and swap scripts) name the verb, never the script.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly REL_BIN="${REPO_ROOT}/backend/target/debug/cms-proxy-reload"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/proxy-reload/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/proxy-reload-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/proxy-reload-class"
readonly SCRIPT="${REPO_ROOT}/scripts/__domain_proxy_reload.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

ensure_binary() {
  if [[ -x "$REL_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$REL_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-proxy-reload ) || exit 1
  [[ -x "$REL_BIN" ]] || { printf 'FAIL: %s was not built\n' "$REL_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree, the log file and the three switches, as
# `class.sh` reads them.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG) ROW_EXTRA+=("STUB_LOG=$value") ;;
      STUB_PROXY_LIST) ROW_EXTRA+=("STUB_PROXY_LIST=$value") ;;
      STUB_DOMAIN_CODE) ROW_EXTRA+=("STUB_DOMAIN_CODE=$value") ;;
      STUB_DOCKER_CODE) ROW_EXTRA+=("STUB_DOCKER_CODE=$value") ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
}

normalise() {
  sed -e "s#$ROW_TREE#<tree>#g" "$1"
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv=()
  [[ -z "$args" ]] || read -r -a argv <<<"$args"
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_TREE/bin:$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" "${ROW_EXTRA[@]}" \
      "$REL_BIN" "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  normalise "$SB/stdout" >"$SB/stdout.n"
  normalise "$SB/stderr" >"$SB/stderr.n"
  if [[ -f "$ROW_TREE/order" ]]; then normalise "$ROW_TREE/order" >"$SB/order.n"; else : >"$SB/order.n"; fi
  cmp -s "$CAPTURES/$name/order" "$SB/order.n" || { no "$name: order differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "$name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "$name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "$name: exit $code, stdout, stderr and order equal the shell's"
}

# The shim: a throwaway tree holding a copy of `./cms` with the repo's debug build linked where the
# shim resolves it, so `./cms domain-proxy-reload …` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv=()
  [[ -z "$args" ]] || read -r -a argv <<<"$args"
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env PATH="$ROW_TREE/bin:$PATH" HOME="${HOME:-/tmp}" "${ROW_EXTRA[@]}" \
      ./cms domain-proxy-reload "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  normalise "$SB/stdout" >"$SB/stdout.n"
  normalise "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms domain-proxy-reload answers like the shell (exit $code)"
}

# A tree with no `scripts/__domain_proxy_reload.sh` at all, and no `scripts/__domain.sh`: the answer
# for an unknown argument and the no-front case never needs either; a domain that cannot spawn is
# the fallback warning in non-strict mode and the "not re-rendered" failure in strict mode.
check_no_script() {
  local tree code
  tree="$(mktemp -d)"
  mkdir -p "$tree/bin"
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  ps) printf 'grader-nginx-proxy\n' ;;
  exec) ;;
esac
exit 0
STUB
  chmod +x "$tree/bin/docker"
  ( cd "$tree" && env -i PATH="$tree/bin:/usr/bin:/bin" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" \
      "$REL_BIN" --help ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  if [[ "$code" == 2 ]] && cmp -s "$SB/stdout" "$CAPTURES/proxy-reload-unknown-arg/stdout" &&
    cmp -s "$SB/stderr" "$CAPTURES/proxy-reload-unknown-arg/stderr"; then
    ok "no script in the tree: an unknown argument is the shell's refusal (exit 2)"
  else
    no "no script in the tree: an unknown argument differs (exit $code)"
  fi
  ( cd "$tree" && env -i PATH="$tree/bin:/usr/bin:/bin" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" \
      "$REL_BIN" --strict ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  if [[ "$code" == 1 ]] && cmp -s "$SB/stdout" "$CAPTURES/proxy-reload-domain-fail-strict/stdout" &&
    cmp -s "$SB/stderr" "$CAPTURES/proxy-reload-domain-fail-strict/stderr"; then
    ok "no script in the tree: --strict with no domain tool is the shell's 'not re-rendered' refusal (exit 1)"
  else
    no "no script in the tree: --strict with no domain tool differs (exit $code)"
  fi
  rm -rf "$tree"
}

printf '\nevery captured row is the binary answer\n'
ensure_binary
SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT
while IFS=$'\t' read -r leaf row _ env _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}" "$args"
done <"$CASES"

printf '\nthe ./cms shim routes domain-proxy-reload to the Rust binary\n'
check_shim proxy-reload-ok default ""
check_shim proxy-reload-strict-ok default "--strict"
check_shim proxy-reload-strict-no-front no-front "--strict"
check_shim proxy-reload-unknown-arg default "--help"

printf '\nthe answer needs no script in the tree\n'
check_no_script

printf '\nthe script is gone, behind a ledger row that names the class\n'
if [[ ! -e "$SCRIPT" ]]; then
  ok "scripts/__domain_proxy_reload.sh is deleted"
else
  no "scripts/__domain_proxy_reload.sh is still present"
fi
if grep -q 'class.sh check --class proxy-reload' "${REPO_ROOT}/verify/retire/ledger.toml"; then
  ok "the ledger row names the proxy-reload class as its proof"
else
  no "no ledger row proves scripts/__domain_proxy_reload.sh with the proxy-reload class"
fi

printf '\nthe callers name the verb, not the script\n'
if grep -q '^DOMAIN_PROXY_RELOAD := ./cms domain-proxy-reload$' "${REPO_ROOT}/Makefile"; then
  ok "Makefile: DOMAIN_PROXY_RELOAD runs ./cms domain-proxy-reload"
else
  no "Makefile does not run the verb"
fi
if grep -q 'RELOAD_VERB: &str = "domain-proxy-reload"' "${REPO_ROOT}/tools/cms-tui/src/core/docker.rs" &&
  grep -q 'run_verb(RELOAD_VERB, &\[\])' "${REPO_ROOT}/tools/cms-tui/src/core/docker.rs" &&
  ! grep -q '__domain_proxy_reload.sh' "${REPO_ROOT}/tools/cms-tui/src/core/docker.rs"; then
  ok "TUI: DockerClient::deploy runs the verb through run_verb"
else
  no "TUI docker.rs still names the script or not the verb"
fi
if grep -q 'domain-proxy-reload --strict' "${REPO_ROOT}/scripts/__admin_panel_swap.sh" &&
  ! grep -q '__domain_proxy_reload.sh' "${REPO_ROOT}/scripts/__admin_panel_swap.sh" &&
  grep -q 'domain-proxy-reload --strict' "${REPO_ROOT}/scripts/__admin_panel_deploy.sh" &&
  ! grep -q '__domain_proxy_reload.sh' "${REPO_ROOT}/scripts/__admin_panel_deploy.sh"; then
  ok "admin-panel deploy and swap scripts: the strict reload goes through ./cms domain-proxy-reload"
else
  no "an admin-panel script still names the script or not the verb"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
