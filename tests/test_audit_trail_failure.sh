#!/usr/bin/env bash
# tests/test_audit_trail_failure.sh — a refused audit write fails the action that needed it.
#
# WHY a database: the defect was a swallowed INSERT error, so no static check and no mock can
# prove the caller now reports failure. admin-panel/tooling/scripts/audit-trail-probe.ts drives the
# panel's own recordAudit under an admin actor and files the row under a different actor,
# which the audit_log append policy refuses. Both directions run: the refusal must fail the
# action, and the same action must still succeed when the trail commits (negative control).
#
# Usage:
#   CMS_AUDIT_TEST_DATABASE_URL=postgresql://cmsuser:...@127.0.0.1:5432/cmsdb \
#     bash tests/test_audit_trail_failure.sh
set -u

SCRIPT_DIR="$(cd -- "$(dirname -- "$BASH_SOURCE")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
PANEL="$ROOT/admin-panel/tooling"
DB_URL="${CMS_AUDIT_TEST_DATABASE_URL:-}"

if [ -z "$DB_URL" ]; then
  echo "SKIP: set CMS_AUDIT_TEST_DATABASE_URL to a migrated database to run the live half"
  exit 0
fi
if ! command -v bun >/dev/null 2>&1; then
  echo "SKIP: bun is not on PATH, so the panel probe cannot run here"
  exit 0
fi
if [ ! -d "$PANEL/node_modules/@prisma/client" ]; then
  echo "SKIP: admin-panel tooling dependencies (and the generated Prisma client) are not installed"
  exit 0
fi

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

run_probe() { # <mode> <label>
  if ( cd "$PANEL" && DATABASE_URL="$DB_URL" bun scripts/audit-trail-probe.ts "$1" ); then
    ok "$2"
  else
    no "$2"
  fi
}

printf '== a refused audit write fails the action ==\n'
run_probe --expect-failure "the caller reports failure and the cause is the audit_log policy"

printf '== the same action succeeds when the trail commits ==\n'
run_probe --expect-success "a committed trail leaves the action successful"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
