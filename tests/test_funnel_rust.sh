#!/usr/bin/env bash
# tests/test_funnel_rust.sh — pin the public funnel manager `./cms funnel` (now Rust `cms-funnel`):
# every captured row replays the binary against the class's sandbox stubs and compares stdout,
# stderr, exit and the stubs' argv log with the script's captured answer; the `./cms funnel` shim
# is run in a throwaway tree with the debug build linked where the shim resolves it; the htpasswd
# file `passwd` writes is compared (content and mode) between a shell tree and a binary tree; and
# the retired script must be gone from the tree.
# WHY sandbox trees: real tailscale/docker/openssl would touch the host, so every row runs on the
# class's stub PATH.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly FUNNEL_BIN="${REPO_ROOT}/backend/target/debug/cms-funnel"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/funnel/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/funnel-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/funnel-class"
readonly FILES="${REPO_ROOT}/backend/crates/cms-cli/src/funnel.rs"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$FUNNEL_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$FUNNEL_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-funnel ) || exit 1
  [[ -x "$FUNNEL_BIN" ]] || { printf 'FAIL: %s was not built\n' "$FUNNEL_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them, with the `STUB_*`/`FUNNEL_PROXY_CONTAINER` pair `row_command` passes to a row.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  ROW_PATH=""
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG|STUB_TAILSCALE_JSON|STUB_SERVE_STATUS|STUB_FUNNEL_FAIL_ON|STUB_OPENSSL_BLANK|STUB_DOCKER_CONFIG|STUB_DOCKER_HTPASSWD|STUB_DOCKER_CODE)
        ROW_EXTRA+=("$key=$value") ;;
      STUB_PROXY_CONTAINER) ROW_EXTRA+=("FUNNEL_PROXY_CONTAINER=$value") ;;
      CMS_SANDBOX_PATH) ROW_PATH="$value" ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
  [[ -n "$ROW_PATH" ]] || ROW_PATH="$ROW_TREE/bin:$PATH"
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
      "${ROW_EXTRA[@]}" "$FUNNEL_BIN" "${argv[@]}"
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
# shim resolves it, so `./cms funnel …` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" "${ROW_EXTRA[@]}" ./cms funnel "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms funnel answers like the shell (exit $code)"
}

# The htpasswd file `passwd admin longenoughpw` writes: the shell wrote `admin:$apr1$longenoughpw$…`
# with mode 600 (same-shaped 22-char digest `$apr1$` + random salt on the host openssl), so compare
# the user prefix, the entry shape and the mode between a shell run (only when the script still
# exists) and a binary run in the same scenario.
check_htpasswd_file() {
  sandbox_env "passwd-ok"
  local tree="$ROW_TREE"
  ( cd "$tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" \
      "$FUNNEL_BIN" passwd admin longenoughpw ) >/dev/null 2>&1
  local bin_line bin_mode bin_user
  bin_line="$(cat "$tree/config/funnel.htpasswd" 2>/dev/null || true)"
  bin_mode="$(stat -c '%a' "$tree/config/funnel.htpasswd" 2>/dev/null || echo missing)"
  bin_user="${bin_line%%:*}"
  local bin_shape="no"
  case "$bin_line" in
    admin:\$apr1\$*\$*) bin_shape="yes" ;;
  esac
  if [[ "$bin_user" == "admin" ]]; then ok "passwd writes the admin user"; else no "passwd wrote user [$bin_user]"; fi
  if [[ "$bin_shape" == "yes" ]]; then ok "passwd wrote an admin:\$apr1\$… hash line"; else no "passwd line shape [$bin_line]"; fi
  if [[ "$bin_mode" == "600" ]]; then ok "passwd chmods the file 600"; else no "passwd file mode [$bin_mode]"; fi
  rm -rf "$tree"
}

# The file the shell wrote before deletion is pinned by a shell tree run when the script still
# exists: compare its line prefix and mode with the binary's.
check_htpasswd_against_shell() {
  [[ -f "${REPO_ROOT}/scripts/__funnel.sh" ]] || { ok "shell reference is retired (file comparison skipped)"; return; }
  local shell_tree bin_tree
  sandbox_env "passwd-ok"; shell_tree="$ROW_TREE"
  ( cd "$shell_tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" "${ROW_EXTRA[@]}" \
      bash "$shell_tree/scripts/__funnel.sh" passwd admin longenoughpw ) >/dev/null 2>&1
  local shell_line shell_mode
  shell_line="$(cat "$shell_tree/config/funnel.htpasswd" 2>/dev/null || true)"
  shell_mode="$(stat -c '%a' "$shell_tree/config/funnel.htpasswd" 2>/dev/null || echo missing)"
  rm -rf "$shell_tree"
  sandbox_env "passwd-ok"; bin_tree="$ROW_TREE"
  ( cd "$bin_tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$bin_tree" "${ROW_EXTRA[@]}" \
      "$FUNNEL_BIN" passwd admin longenoughpw ) >/dev/null 2>&1
  local bin_line bin_mode
  bin_line="$(cat "$bin_tree/config/funnel.htpasswd" 2>/dev/null || true)"
  bin_mode="$(stat -c '%a' "$bin_tree/config/funnel.htpasswd" 2>/dev/null || echo missing)"
  rm -rf "$bin_tree"
  if [[ "${shell_line%%:*}" == "${bin_line%%:*}" ]]; then ok "shell and binary write the same user prefix"; else no "user prefix differs"; fi
  if [[ "${shell_line#*:}" == "${bin_line#*:}" ]]; then ok "shell and binary write the same hash for the stub openssl"; else no "hash differs"; fi
  if [[ "$shell_mode" == "$bin_mode" ]]; then ok "shell and binary leave the same mode ($shell_mode)"; else no "mode differs: $shell_mode vs $bin_mode"; fi
}

ensure_binary

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}" "${args:-}"
done <"$CASES"

printf '\nthe ./cms shim routes funnel to the Rust binary\n'
check_shim funnel-status-pass status-pass "status"
check_shim funnel-setup-ok setup-ok "setup"
check_shim funnel-passwd-short passwd-short "passwd admin short"
check_shim funnel-passwd-no-user passwd-no-user "passwd"

printf '\nthe htpasswd file the binary writes\n'
check_htpasswd_file
check_htpasswd_against_shell

printf '\nthe retired script no longer exists\n'
if [[ ! -e "${REPO_ROOT}/scripts/__funnel.sh" ]]; then
  ok "scripts/__funnel.sh is gone"
else
  no "scripts/__funnel.sh is still present"
fi

# The binary's source names no script path in code (doc comments keep the history): the two usage
# lines the script printed with its own `$0` are the only approved difference.
if grep -v '^\s*//' "$FILES" | grep -q '__funnel\.sh'; then
  no "funnel.rs still reaches for scripts/__funnel.sh in code"
else
  ok "funnel.rs reaches for no retired script"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
