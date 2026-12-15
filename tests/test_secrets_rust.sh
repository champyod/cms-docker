#!/usr/bin/env bash
# tests/test_secrets_rust.sh — pin what `./cms secrets` does: the shim routes the verb to the Rust
# `cms-secrets`, which answers the argument surface and the read-only `--audit` itself (the TUI
# wrapper line never appears) and relays `--generate`/`--apply` to scripts/__secrets-rotate.sh.
# WHY a sandbox tree: the audit reads the tree's `.env` and config files, so the audit rows run
# against the `secrets` class's throwaway trees, never against this checkout's live `.env`.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly SECRETS_BIN="${REPO_ROOT}/backend/target/debug/cms-secrets"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/secrets-class"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/secrets/sandbox.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$SECRETS_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$SECRETS_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-secrets ) || exit 1
  [[ -x "$SECRETS_BIN" ]] || { printf 'FAIL: %s was not built\n' "$SECRETS_BIN" >&2; exit 1; }
}

install_stubs() {
  mkdir -p "$SB/bin"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/docker"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/make"
  chmod +x "$SB/bin/docker" "$SB/bin/make"
}

# Compare the three answers with the shell's capture, rejecting the TUI wrapper line the shim used
# to print.
compare() {
  local name="$1" code="$2" label="$3"
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$label: exit $code, captured $(cat "$CAPTURES/$name/exit")"; return; }
  cmp -s "$SB/stdout" "$CAPTURES/$name/stdout" || { no "$label: stdout differs"; return; }
  cmp -s "$SB/stderr" "$CAPTURES/$name/stderr" || { no "$label: stderr differs"; return; }
  if grep -q 'Error: command exited with status' "$SB/stderr"; then
    no "$label: the TUI wrapper line appeared"
    return
  fi
  ok "$label: exit $code, stdout and stderr equal the shell's"
}

# The shim path: `./cms secrets <args>` from the repo root. `./cms` `cd`s to its own directory and
# pins CMS_REPO_ROOT to "$PWD", so the rows it answers without reading a tree run here.
check_row() {
  local name="$1" label="$2"
  shift 2
  ( cd "$REPO_ROOT" && PATH="$SB/bin:$PATH" ./cms secrets "$@" ) >"$SB/stdout" 2>"$SB/stderr"
  compare "$name" "$?" "$label"
}

# The audit rows: the shim's own handover (`CMS_REPO_ROOT` is "$PWD" after its `cd`), so the tree is
# the directory the binary is started in — a throwaway one, with the stubs first on PATH.
check_audit() {
  local name="$1" scenario="$2" label="$3" tree
  tree="$(bash "$SANDBOX" "$scenario" | sed -n 's/^TREE=//p')"
  ( cd "$tree" && PATH="$SB/bin:$PATH" "$SECRETS_BIN" --audit ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

ensure_binary
install_stubs
check_row secrets-help "cms secrets --help answers in Rust" --help
check_row secrets-noargs "cms secrets with no mode answers in Rust"
check_row secrets-unknown "cms secrets --nope answers in Rust" --nope
check_audit secrets-audit-noenv no-env "cms secrets --audit on a tree with no .env answers in Rust"
check_audit secrets-audit-weak weak "cms secrets --audit on weak secrets answers in Rust"
check_audit secrets-audit-clean clean "cms secrets --audit on strong secrets answers in Rust"
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
