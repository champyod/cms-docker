#!/usr/bin/env bash
# Negative controls for scripts/__check_coverage_register.sh.
#
# WHY: a gate that cannot fail is an assertion, not a check. These controls prove that a lost
# row and an invalid disposition each turn the gate red while the real register stays green.
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
GATE="${REPO_ROOT}/scripts/__check_coverage_register.sh"
REGISTER="${REPO_ROOT}/dev/migration/COVERAGE-REGISTER.md"
TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/cms-coverage-tests.XXXXXX")"
trap 'rm -rf -- "$TMP_ROOT"' EXIT

pass=0
fail=0
run_case() {
  name="$1"
  expected="$2"
  shift 2
  if "$@" >/dev/null 2>&1; then actual=0; else actual=1; fi
  if [ "$actual" -eq "$expected" ]; then
    printf 'ok: %s\n' "$name"
    pass=$((pass + 1))
  else
    printf 'FAIL: %s (exit %s, wanted %s)\n' "$name" "$actual" "$expected"
    fail=$((fail + 1))
  fi
}

run_case "real register passes" 0 bash "$GATE"

cp "$REGISTER" "$TMP_ROOT/missing.md"
sed -i '/^| PY-0001 |/d' "$TMP_ROOT/missing.md"
run_case "lost Python row fails" 1 bash "$GATE" "$TMP_ROOT/missing.md"

cp "$REGISTER" "$TMP_ROOT/bad-disposition.md"
sed -i '/^| PY-0001 |/ s/| port-target |/| bogus-disposition |/' "$TMP_ROOT/bad-disposition.md"
run_case "invalid disposition fails" 1 bash "$GATE" "$TMP_ROOT/bad-disposition.md"

cp "$REGISTER" "$TMP_ROOT/lost-ts.md"
sed -i '/^| TS-0001 |/d' "$TMP_ROOT/lost-ts.md"
run_case "lost TypeScript row fails" 1 bash "$GATE" "$TMP_ROOT/lost-ts.md"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
