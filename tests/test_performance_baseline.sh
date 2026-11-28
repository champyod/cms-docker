#!/usr/bin/env bash
# Negative controls for scripts/__check_performance_baseline.sh.
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
GATE="${REPO_ROOT}/scripts/__check_performance_baseline.sh"
MATRIX="${REPO_ROOT}/dev/migration/PERFORMANCE-BASELINE.md"
TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/cms-performance-tests.XXXXXX")"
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

run_case "real matrix passes" 0 bash "$GATE"

cp "$MATRIX" "$TMP_ROOT/lost-row.md"
sed -i '/^| P-12 |/d' "$TMP_ROOT/lost-row.md"
run_case "lost performance row fails" 1 bash "$GATE" "$TMP_ROOT/lost-row.md"

cp "$MATRIX" "$TMP_ROOT/tbd.md"
sed -i '/^| P-01 |/ s/| measured |/| TBD |/' "$TMP_ROOT/tbd.md"
run_case "TBD row fails" 1 bash "$GATE" "$TMP_ROOT/tbd.md"

cp "$MATRIX" "$TMP_ROOT/no-owner.md"
sed -i '/^| P-08 |/ s/| first-slice harness |/| — |/' "$TMP_ROOT/no-owner.md"
run_case "gap without owner fails" 1 bash "$GATE" "$TMP_ROOT/no-owner.md"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
