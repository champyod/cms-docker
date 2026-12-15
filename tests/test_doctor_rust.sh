#!/usr/bin/env bash
# tests/test_doctor_rust.sh — pin what `./cms doctor` does: the shim routes the verb to the Rust
# `cms-doctor`, which answers the argument surface itself (the TUI wrapper line never appears) and
# relays the rest to scripts/__preflight.sh. WHY stubs: the script's checks call docker and make, and
# a stub tree first on PATH keeps them side-effect free.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly DOCTOR_BIN="${REPO_ROOT}/backend/target/debug/cms-doctor"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/doctor-class"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$DOCTOR_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$DOCTOR_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-doctor ) || exit 1
  [[ -x "$DOCTOR_BIN" ]] || { printf 'FAIL: %s was not built\n' "$DOCTOR_BIN" >&2; exit 1; }
}

install_stubs() {
  mkdir -p "$SB/bin"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/docker"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/make"
  chmod +x "$SB/bin/docker" "$SB/bin/make"
}

# Run `./cms doctor <args>` from the repo root with the stub tree first on PATH and compare the three
# answers with the shell's capture, rejecting the TUI wrapper line the shim used to print.
check_row() {
  local name="$1" label="$2"
  shift 2
  ( cd "$REPO_ROOT" && PATH="$SB/bin:$PATH" ./cms doctor "$@" ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$label: exit $code, captured $(cat "$CAPTURES/$name/exit")"; return; }
  cmp -s "$SB/stdout" "$CAPTURES/$name/stdout" || { no "$label: stdout differs"; return; }
  cmp -s "$SB/stderr" "$CAPTURES/$name/stderr" || { no "$label: stderr differs"; return; }
  if grep -q 'Error: command exited with status' "$SB/stderr"; then
    no "$label: the TUI wrapper line appeared"
    return
  fi
  ok "$label: exit $code, stdout and stderr equal the shell's"
}

ensure_binary
install_stubs
check_row doctor-help "cms doctor --help answers in Rust" --help
check_row doctor-arg "cms doctor --nope answers in Rust" --nope
check_row doctor-stack-missing "cms doctor --stack answers in Rust" --stack
check_row doctor-stack-bad "cms doctor --stack nope answers in Rust" --stack nope
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
