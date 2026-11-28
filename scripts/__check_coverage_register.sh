#!/usr/bin/env bash
# coverage register — every Python and TypeScript backend file has exactly one row.
#
# WHY: a migration register that silently loses a file is worse than no register, because the
# missing row reads as "not in scope". This gate compares the register against the tree itself.
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
REGISTER="${1:-${REPO_ROOT}/dev/migration/COVERAGE-REGISTER.md}"

[ -f "$REGISTER" ] || {
  printf 'coverage register missing: %s\n' "$REGISTER"
  exit 1
}

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/cms-coverage-register.XXXXXX")"
trap 'rm -rf -- "$TMP_ROOT"' EXIT

fail=0
fail_line() {
  printf 'FAIL: %s\n' "$1" >&2
  fail=1
}

# The six allowed dispositions are deliberately absent: a register row is either a backend
# target or an approved retirement. Frontend rows live in the retained table, not here.
awk -F'|' '
  /^\| PY-[0-9]+ \|/ || /^\| TS-[0-9]+ \|/ {
    disposition=$6
    gsub(/^[ \t]+|[ \t]+$/, "", disposition)
    if (disposition != "port-target" && disposition != "retire-with-approval") {
      printf "row %s has invalid disposition: %s\n", $2, disposition
      bad=1
    }
    rows++
  }
  END { exit bad }
' "$REGISTER" || fail_line "invalid disposition"

awk -F'`' '
  substr($0,1,5) == "| PY-" { print $2 }
' "$REGISTER" | LC_ALL=C sort > "$TMP_ROOT/python-register"
awk -F'`' '
  substr($0,1,5) == "| TS-" { print $2 }
' "$REGISTER" | LC_ALL=C sort > "$TMP_ROOT/typescript-register"

duplicates="$(cat "$TMP_ROOT/python-register" "$TMP_ROOT/typescript-register" | LC_ALL=C sort | uniq -d)"
[ -z "$duplicates" ] || fail_line "duplicate row paths: ${duplicates}"

find "$REPO_ROOT/src" -name '*.py' -printf 'src/%P\n' | LC_ALL=C sort > "$TMP_ROOT/python-tree"
if ! diff -u "$TMP_ROOT/python-tree" "$TMP_ROOT/python-register" > "$TMP_ROOT/python-diff"; then
  sed -n '1,40p' "$TMP_ROOT/python-diff" >&2
  fail_line "Python register does not match src/"
fi

{
  find "$REPO_ROOT/admin-panel/src/app/actions" \
       "$REPO_ROOT/admin-panel/src/app/api" \
       "$REPO_ROOT/admin-panel/src/cli" \
       -type f \( -name '*.ts' -o -name '*.tsx' \) -printf '%p\n'
  grep -rlE "'use server'|\"use server\"|@prisma/client|@/lib/prisma" \
       "$REPO_ROOT/admin-panel/src/lib" \
       --include='*.ts' --include='*.tsx' || true
} | sed "s|^${REPO_ROOT}/||" | LC_ALL=C sort > "$TMP_ROOT/typescript-tree"
if ! diff -u "$TMP_ROOT/typescript-tree" "$TMP_ROOT/typescript-register" > "$TMP_ROOT/typescript-diff"; then
  sed -n '1,40p' "$TMP_ROOT/typescript-diff" >&2
  fail_line "TypeScript register does not match the backend tree"
fi

python_rows="$(wc -l < "$TMP_ROOT/python-register" | tr -d ' ')"
typescript_rows="$(wc -l < "$TMP_ROOT/typescript-register" | tr -d ' ')"
printf 'coverage register: %s Python + %s TypeScript backend rows\n' "$python_rows" "$typescript_rows"

if [ "$fail" -ne 0 ]; then
  printf 'coverage register is not authoritative\n' >&2
  exit 1
fi
