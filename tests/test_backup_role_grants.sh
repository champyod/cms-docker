#!/usr/bin/env bash
# tests/test_backup_role_grants.sh — the role bootstrap must grant cms_backup read access on tables
# cmsuser does not own.
#
# WHY this suite exists: WS-76 made cms_backup SELECT-only by revoking its membership in cmsuser, and
# the only surviving grant covers tables cmsuser creates. Every table the platform roles own
# (cms_platform_owner, cms_platform_migrator) therefore has no privilege for cms_backup, and `pg_dump`
# stops on it with "permission denied for table …", which aborts an entire update at its safety
# backup. A grant that covers only one of the three owning roles is the defect, so the suite asks for
# all three and for the default privileges that cover the next table each of them creates.
#
# WHAT it proves, with no Docker, no database and no network:
#   1. the shipped bootstrap, driven through a stub `docker` that records the SQL psql receives, asks
#      for SELECT on every public table and sequence — the objects that already exist;
#   2. it also sets ALTER DEFAULT PRIVILEGES for cmsuser, cms_platform_owner and cms_platform_migrator,
#      so a table created later is covered without another bootstrap run;
#   3. it grants nothing beyond read to cms_backup — no INSERT/UPDATE/DELETE/TRUNCATE, no ALL;
#   4. the grants reach psql after the role files, so cms_backup exists when they are applied;
#   5. a mutant with the grant step deleted still exits 0 but sends none of it — the assertions above
#      are pinned to the step, not to the harness.
#
# Usage: bash tests/test_backup_role_grants.sh
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

pass=0
fail=0
ok() { printf '  ok   %s\n' "$1"; pass=$((pass + 1)); }
no() { printf '  FAIL %s\n' "$1"; fail=$((fail + 1)); }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/cms-backup-grants.XXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# ---------------------------------------------------------------------------
printf '== the bootstrap sends cms_backup the grants it needs ==\n'
# ---------------------------------------------------------------------------
# A whole repository is staged because __apply_sql.sh resolves its root from its own path: it reads
# .env and admin-panel/prisma/sql relative to that root, so the run exercises the shipped file.
stage() { # <dir>
  mkdir -p "$1/scripts/__lib" "$1/admin-panel/prisma/sql"
  cp "${ROOT}/scripts/__apply_sql.sh" "$1/scripts/"
  cp "${ROOT}/scripts/__lib/common.sh" "$1/scripts/__lib/"
  printf '%s\n' 'POSTGRES_USER=cmsuser' 'POSTGRES_PASSWORD=stub' 'POSTGRES_DB=cmsdb' \
    'POSTGRES_BACKUP_PASSWORD=stub' 'ADMIN_LOGIN_PASSWORD=stub' 'ADMIN_READ_PASSWORD=stub' \
    'ADMIN_SECURITY_PASSWORD=stub' 'ADMIN_MIGRATE_PASSWORD=stub' > "$1/.env"
  # The player that creates the backup role: the grant is only legal once this has run.
  printf 'CREATE ROLE cms_backup NOLOGIN;\n' > "$1/admin-panel/prisma/sql/20260101000000_test_roles.sql"
}

# The stub answers the three questions the bootstrap asks docker, and appends every SQL body psql
# would have been fed. Anything else is answered as success, so an unexpected call shows up as a
# missing assertion rather than as a false pass.
cat > "${WORK}/docker" <<'STUB'
#!/usr/bin/env bash
if [[ "${1:-}" == "ps" ]]; then
  printf 'cms-database\n'
  exit 0
fi
if [[ "${1:-}" == "exec" ]]; then
  case "$*" in
    *pg_auth_members*) printf '0\n' ;;          # cms_backup holds no membership in cmsuser
    *"SELECT 1"*) printf '1\n' ;;               # the postgres superuser path is available
    *"-f -"*) cat >> "$GRANT_CAPTURE" ;;         # the SQL the script pipes into psql
  esac
  exit 0
fi
exit 0
STUB
chmod +x "${WORK}/docker"

run_bootstrap() { # <staged repo dir> <capture file>; sets RC
  GRANT_CAPTURE="$2" PATH="${WORK}:${PATH}" \
    bash -c "cd \"$1\" && bash scripts/__apply_sql.sh --bootstrap-roles" >> "${WORK}/run.log" 2>&1
  RC=$?
}

STAGE="${WORK}/repo"
stage "$STAGE"
: > "${WORK}/sent.sql"
run_bootstrap "$STAGE" "${WORK}/sent.sql"

if [[ "${RC:-1}" -eq 0 ]]; then
  ok "the bootstrap completes (exit 0)"
else
  no "the bootstrap failed (exit ${RC})"
  sed 's/^/        /' "${WORK}/run.log"
fi

if [[ -s "${WORK}/sent.sql" ]]; then
  ok "the bootstrap sent SQL to psql"
else
  no "the bootstrap sent no SQL — the harness never reached the grant step"
  sed 's/^/        /' "${WORK}/run.log"
fi

SENT="${WORK}/sent.sql"
expect_sent() { # <sql fragment> <description>
  if grep -qF -- "$1" "$SENT"; then
    ok "$2"
  else
    no "$2 — missing: $1"
  fi
}

expect_sent 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup;' \
  "every existing table is readable, whatever role owns it"
expect_sent 'GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO cms_backup;' \
  "every existing sequence is readable"

for role in cmsuser cms_platform_owner cms_platform_migrator; do
  expect_sent "ALTER DEFAULT PRIVILEGES FOR ROLE ${role} IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;" \
    "a table ${role} creates next is readable"
  expect_sent "ALTER DEFAULT PRIVILEGES FOR ROLE ${role} IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;" \
    "a sequence ${role} creates next is readable"
done

# ---------------------------------------------------------------------------
printf '\n== the backup role stays read-only ==\n'
# ---------------------------------------------------------------------------
if grep -nE 'GRANT[^;]*\b(INSERT|UPDATE|DELETE|TRUNCATE|ALL PRIVILEGES)\b[^;]*cms_backup' "$SENT" >/dev/null 2>&1; then
  no "a write privilege reaches cms_backup:"
  grep -nE 'GRANT[^;]*\b(INSERT|UPDATE|DELETE|TRUNCATE|ALL PRIVILEGES)\b[^;]*cms_backup' "$SENT" | sed 's/^/        /'
else
  ok "no INSERT/UPDATE/DELETE/TRUNCATE/ALL on cms_backup"
fi

if grep -qE 'GRANT[[:space:]]+cmsuser[[:space:]]+TO[[:space:]]+cms_backup' "$SENT"; then
  no "the bootstrap re-grants cmsuser membership to cms_backup — WS-76 closed that door"
else
  ok "no membership in cmsuser is granted back"
fi

# ---------------------------------------------------------------------------
printf '\n== the grants land after the role that they name exists ==\n'
# ---------------------------------------------------------------------------
ROLE_CREATE_AT="$(grep -n 'CREATE ROLE cms_backup' "$SENT" | head -n1 | cut -d: -f1)"
GRANT_AT="$(grep -n 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup' "$SENT" | head -n1 | cut -d: -f1)"
if [[ -n "$ROLE_CREATE_AT" && -n "$GRANT_AT" && "$ROLE_CREATE_AT" -lt "$GRANT_AT" ]]; then
  ok "the role file is applied before the grant (line ${ROLE_CREATE_AT} < ${GRANT_AT})"
else
  no "the grant does not follow the role creation (role=${ROLE_CREATE_AT:-none} grant=${GRANT_AT:-none})"
fi

# ---------------------------------------------------------------------------
printf '\n== the mutant without the grant step sends nothing (control) ==\n'
# ---------------------------------------------------------------------------
# Without this, every assertion above could be satisfied by a harness that fabricates SQL. The mutant
# is the shipped script with the one call removed, so it must exit 0 and send no grant at all.
MUTANT="${WORK}/mutant"
stage "$MUTANT"
sed -i '/granting cms_backup read access/,/^  fi$/d' "${MUTANT}/scripts/__apply_sql.sh"
: > "${WORK}/mutant.sql"
run_bootstrap "$MUTANT" "${WORK}/mutant.sql"

if [[ "${RC:-1}" -eq 0 ]]; then
  ok "the mutant still exits 0 (so the grant step is not what makes the run pass)"
else
  no "the mutant failed for an unrelated reason (exit ${RC})"
  sed 's/^/        /' "${WORK}/run.log"
fi

if grep -qF 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup;' "${WORK}/mutant.sql"; then
  no "the mutant still sends the grant — the assertion is not pinned to the step"
else
  ok "the mutant sends no grant"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
