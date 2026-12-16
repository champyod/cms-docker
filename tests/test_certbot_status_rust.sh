#!/usr/bin/env bash
# tests/test_certbot_status_rust.sh — pin `./cms certbot-status` (now Rust `cms-certbot-status`,
# `scripts/__certbot_status.sh` deleted behind a ledger row): every captured row replays the binary
# in the class sandbox and compares stdout, stderr, exit and the stubs' argv log with the shell's
# captured answer; the `./cms certbot-status` shim is run in a throwaway tree with the debug build
# linked where the shim resolves it; the answer needs no script in the tree; the script is gone and
# its ledger row names the class; the preflight check names the verb, never the script.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly REL_BIN="${REPO_ROOT}/backend/target/debug/cms-certbot-status"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/certbot-status/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/certbot-status-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/certbot-status-class"
readonly SCRIPT="${REPO_ROOT}/scripts/__certbot_status.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

ensure_binary() {
  if [[ -x "$REL_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$REL_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-certbot-status ) || exit 1
  [[ -x "$REL_BIN" ]] || { printf 'FAIL: %s was not built\n' "$REL_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree, the log file and the stub switch, as
# `class.sh` reads them.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  ROW_CERTBOT_LIST=""
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG) ROW_EXTRA+=("STUB_LOG=$value") ;;
      STUB_CERTBOT_LIST) ROW_CERTBOT_LIST="$value" ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
}

normalise() {
  sed -e "s#$ROW_TREE#<tree>#g" "$1"
}

# The row's environment: the stub switch and, for the `env-wins` shape, a DOMAIN_NAME the `.env`
# must beat, so the binary sees the same variable the shell capture saw.
row_env() {
  local scenario="$1"
  ROW_STUB=(STUB_LOG="${ROW_EXTRA[0]#STUB_LOG=}" STUB_CERTBOT_LIST="${ROW_CERTBOT_LIST}")
  ROW_DOMAIN=()
  if [[ "$scenario" == env-wins ]]; then
    ROW_DOMAIN=("DOMAIN_NAME=${ROW_TREE##*/}.env.example.org")
  fi
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv=()
  [[ -z "$args" ]] || read -r -a argv <<<"$args"
  sandbox_env "$scenario"
  row_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="${ROW_TREE}/bin:${PATH}" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" \
      "${ROW_DOMAIN[@]}" "${ROW_STUB[@]}" "$REL_BIN" "${argv[@]}"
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
# shim resolves it, so `./cms certbot-status` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" code failed=0
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env PATH="${ROW_TREE}/bin:${PATH}" HOME="${HOME:-/tmp}" STUB_LOG="${ROW_EXTRA[0]#STUB_LOG=}" \
      STUB_CERTBOT_LIST="${ROW_CERTBOT_LIST}" ./cms certbot-status
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  normalise "$SB/stdout" >"$SB/stdout.n"
  normalise "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms certbot-status answers like the shell (exit $code)"
}

# A tree with no `scripts/__certbot_status.sh` at all: the pending answer never needs it.
check_no_script() {
  local tree code
  tree="$(mktemp -d)"
  mkdir -p "$tree/bin" "$tree/config/letsencrypt"
  printf 'DOMAIN_NAME=x.example.org\n' >"$tree/.env"
  printf 'pending\n' >"$tree/config/letsencrypt/certbot-status"
  cat >"$tree/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  ps) printf 'grader-certbot\n' ;;
esac
exit 0
STUB
  chmod +x "$tree/bin/docker"
  ( cd "$tree" && env -i PATH="$tree/bin:/usr/bin:/bin" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" \
      "$REL_BIN" ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  if [[ "$code" == 1 ]] && cmp -s "$SB/stdout" "$CAPTURES/certbot-status-pending/stdout" &&
    cmp -s "$SB/stderr" "$CAPTURES/certbot-status-pending/stderr"; then
    ok "no script in the tree: a pending status is the shell's answer (exit 1)"
  else
    no "no script in the tree: a pending status differs (exit $code)"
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

printf '\nthe ./cms shim routes certbot-status to the Rust binary\n'
check_shim certbot-status-present present
check_shim certbot-status-ok-but-absent ok-absent
check_shim certbot-status-pending-detail pending-detail
check_shim certbot-status-no-status no-status
check_shim certbot-status-no-domain no-domain

printf '\nthe answer needs no script in the tree\n'
check_no_script

printf '\nthe script is gone, behind a ledger row that names the class\n'
if [[ ! -e "$SCRIPT" ]]; then
  ok "scripts/__certbot_status.sh is deleted"
else
  no "scripts/__certbot_status.sh is still present"
fi
if grep -q 'class.sh check --class certbot-status' "${REPO_ROOT}/verify/retire/ledger.toml"; then
  ok "the ledger row names the certbot-status class as its proof"
else
  no "no ledger row proves scripts/__certbot_status.sh with the certbot-status class"
fi

printf '\nthe caller names the verb, not the script\n'
if grep -q 'certbot-status 2>&1' "${REPO_ROOT}/scripts/__preflight.sh" &&
  ! grep -q '__certbot_status.sh' "${REPO_ROOT}/scripts/__preflight.sh"; then
  ok "preflight: check_certbot_issuance runs ./cms certbot-status and never names the script"
else
  no "preflight still names the script or does not run the verb"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
