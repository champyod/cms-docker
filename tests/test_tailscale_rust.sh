#!/usr/bin/env bash
# tests/test_tailscale_rust.sh — pin the tailnet HTTPS front `./cms tailscale` (now Rust
# `cms-tailscale`): every captured row replays the binary against the class's sandbox stubs and
# compares stdout, stderr, exit and the stubs' argv log with the script's captured answer; the
# `./cms tailscale` shim is run in a throwaway tree with the debug build linked where the shim
# resolves it; the config.toml `--hide-ports` rewrite is compared with the text the script's own
# python pass produced (hand-computed here, so it holds after the script is gone); the `.env`-less
# default mapping is pinned; and the retired script must be gone from the tree.
# WHY sandbox trees: real tailscale/sudo/make would touch the host, so every row runs on the
# class's stub PATH.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly TS_BIN="${REPO_ROOT}/backend/target/debug/cms-tailscale"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/tailscale/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/tailscale-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/tailscale-class"
readonly FILES="${REPO_ROOT}/backend/crates/cms-cli/src/tailscale.rs"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$TS_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$TS_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-tailscale ) || exit 1
  [[ -x "$TS_BIN" ]] || { printf 'FAIL: %s was not built\n' "$TS_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them, with the `STUB_*`/`TS_DRY_RUN` pair `row_command` passes to a row.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_EXTRA=()
  ROW_PATH=""
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG|STUB_TAILSCALE_JSON|STUB_TAILSCALE_STATUS|STUB_SERVE_STATUS|STUB_SERVE_STATUS_CODE|STUB_TAILSCALE_FAIL_ON|STUB_SUDO_TAILSCALE_CODE|STUB_CMS_SYNC_CODE|STUB_MAKE_OVERRIDE_CODE|STUB_MAKE_PLAIN_CODE)
        ROW_EXTRA+=("$key=$value") ;;
      STUB_TS_DRY_RUN) ROW_EXTRA+=("TS_DRY_RUN=$value") ;;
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
      "${ROW_EXTRA[@]}" "$TS_BIN" "${argv[@]}"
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
# shim resolves it, so `./cms tailscale …` runs the same binary the rows above ran. The tree's own
# `./cms` stub (the rewrite path's config sync) is replaced for this check.
check_shim() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv
  read -r -a argv <<<"${args:-}"
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" "${ROW_EXTRA[@]}" ./cms tailscale "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms tailscale answers like the shell (exit $code)"
}

# The config.toml the binary's `--hide-ports` rewrite leaves on disk: for the `other` fixture the
# script's python pass (re.subn per key, first match, whole line replaced) produced exactly this text.
check_rewrite_file() {
  sandbox_env hide-rewrite
  local tree="$ROW_TREE"
  ( cd "$tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" \
      "$TS_BIN" setup x --hide-ports ) >/dev/null 2>&1
  cat >"$SB/expected.toml" <<'TOML'
# fixture config
ADMIN_BIND_IP = "127.0.0.1"
ADMIN_PORT_EXTERNAL = 8889
ADMIN_NEXT_BIND_IP = "127.0.0.1"
RANKING_BIND_IP = "127.0.0.1"
RANKING_PORT_EXTERNAL = 8890
TOML
  if cmp -s "$SB/expected.toml" "$tree/config.toml"; then
    ok "hide-ports rewrites the three bind lines in place (whole line, comments dropped)"
  else
    no "hide-ports rewrite differs from the expected config.toml"
    diff -u "$SB/expected.toml" "$tree/config.toml" | head -20 || true
  fi
  rm -rf "$tree"
}

# The `.env`-less row: the three https ports default to 8843/8844/8845 and `setup` fills the
# empty backend port with 8891, while `status` prints the empty one as six spaces.
check_default_mapping() {
  sandbox_env setup-defaults
  local tree="$ROW_TREE"
  ( cd "$tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" \
      "$TS_BIN" setup ) >"$SB/default.out" 2>/dev/null
  local want='[INFO] tailscale serve --https=8843 -> 127.0.0.1:8891  (admin-panel)
[INFO] tailscale serve --https=8844 -> 127.0.0.1:8891  (classic-admin)
[INFO] tailscale serve --https=8845 -> 127.0.0.1:8891  (ranking)'
  if head -3 "$SB/default.out" | cmp -s - <(printf '%s\n' "$want"); then
    ok "no .env: the three default https ports with the 8891 backend fallback"
  else
    no "no .env default mapping differs"
  fi
  rm -rf "$tree"
  sandbox_env status-defaults
  tree="$ROW_TREE"
  ( cd "$tree" && env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$tree" "${ROW_EXTRA[@]}" \
      "$TS_BIN" status ) >"$SB/status-default.out" 2>/dev/null
  if grep -qF '  https://<node>.ts.net:8845   -> 127.0.0.1:       (ranking)' "$SB/status-default.out"; then
    ok "status prints an absent backend port as six spaces"
  else
    no "status default mapping padding differs"
  fi
  rm -rf "$tree"
}

ensure_binary

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}" "${args:-}"
done <"$CASES"

printf '\nthe ./cms shim routes tailscale to the Rust binary\n'
check_shim ts-setup-ok setup-ok "setup"
check_shim ts-status-ok status-ok "status"
check_shim ts-remove-ok remove-ok "remove"
check_shim ts-unknown-verb unknown-verb "nope"

printf '\nthe config.toml the binary writes and the default mapping\n'
check_rewrite_file
check_default_mapping

printf '\nthe retired script no longer exists\n'
if [[ ! -e "${REPO_ROOT}/scripts/__tailscale_serve.sh" ]]; then
  ok "scripts/__tailscale_serve.sh is gone"
else
  no "scripts/__tailscale_serve.sh is still present"
fi

# The binary's source names no script path in code (doc comments keep the history): the usage line
# the script printed with its own `$0` is the only approved difference.
if grep -v '^[[:space:]]*//' "$FILES" | grep -q '__tailscale_serve\.sh'; then
  no "tailscale.rs still reaches for scripts/__tailscale_serve.sh in code"
else
  ok "tailscale.rs reaches for no retired script"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
