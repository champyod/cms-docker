#!/usr/bin/env bash
# performance baseline matrix — completeness gate, not a performance proof.
#
# WHY: a matrix that quietly loses a surface, or leaves a gap without an owner, reads as if the
# baseline covers it. This gate refuses both states; the measured values themselves stay evidence
# only when the commands in the matrix were actually run.
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
MATRIX="${1:-${REPO_ROOT}/dev/migration/PERFORMANCE-BASELINE.md}"

[ -f "$MATRIX" ] || {
  printf 'performance matrix missing: %s\n' "$MATRIX"
  exit 1
}

fail=0
fail_line() {
  printf 'FAIL: %s\n' "$1" >&2
  fail=1
}

if grep -qE '^\| P-[0-9][0-9] \|.*TBD' "$MATRIX"; then
  fail_line "matrix contains a TBD row"
fi

awk -F'|' '
  /^\| P-[0-9][0-9] \|/ {
    for (i = 1; i <= 11; i++) { gsub(/^[ \t]+|[ \t]+$/, "", $i) }
    id=$2; owner=$4; status=$11
    seen[id] = 1
    if (status !~ /^(measured|gap)/) {
      printf "row %s has invalid status: %s\n", id, status
      bad = 1
    }
    if (status ~ /gap/ && (owner == "" || owner == "—")) {
      printf "gap row %s has no owner\n", id
      bad = 1
    }
  }
  END {
    for (i = 1; i <= 14; i++) {
      id = sprintf("P-%02d", i)
      if (!seen[id]) {
        printf "matrix is missing %s\n", id
        bad = 1
      }
    }
    exit bad
  }
' "$MATRIX" || fail_line "performance matrix incomplete"

rows="$(grep -cE '^\| P-[0-9][0-9] \|' "$MATRIX" || true)"
printf 'performance matrix: %s rows\n' "$rows"

if [ "$fail" -ne 0 ]; then
  printf 'performance matrix is not complete\n' >&2
  exit 1
fi
