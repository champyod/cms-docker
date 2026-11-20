#!/usr/bin/env bash
# scripts/__verify_db_guard_ws75_76.sh — red/green proof for WS-75 and WS-76 on a throwaway Postgres.
#
# WHY a container and not the repo's database: both findings are about what a role CAN do, so the proof
# must run against a server whose roles, migration position and applied SQL this script controls. It
# creates its own `postgres:15` container (no published port; psql runs inside it), applies the committed
# SQL it names, and removes the container on exit. Nothing here reads .env, touches a deployed database,
# or needs psql on the host.
#
# WHAT it proves, in order:
#   WS-75, before the guard: an actor-less UPDATE of `authentication` / `enabled` / `username` / `name`
#                            succeeds — that is the defect, not an assumption.
#   WS-75, after the guard:  the same UPDATEs are refused with SQLSTATE 42501, a `last_login_at`-only
#                            update still succeeds, a hostile `search_path` cannot shadow the predicate,
#                            and an admin actor or a staff system identity can still edit — the
#                            documented residual, because `cms.actor` is a claim and not a token.
#   WS-76, before the revoke: cms_backup can UPDATE admins and pg_dump works — owner-equivalent.
#   WS-76, after the revoke:  SELECT and pg_dump still work, UPDATE/DDL/INSERT are refused, BYPASSRLS is
#                            kept, the bootstrap refuses to report a legacy database as fixed, and a live
#                            restore as the owner with RLS suspended puts the rows back and re-arms FORCE.
#
# NO STUB: the five `public.cms_actor*` functions and the three admins policies are extracted from the
# committed migration 20261112120000_security_finding_flips, so a change to the predicate or the policy
# changes what this suite exercises. The live-restore window is extracted the same way from the committed
# scripts/__restore.sh — the DISABLE/ENABLE/FORCE statements this suite runs are the ones that ship.
#
# HOW the refusal is read: each UPDATE runs inside a PL/pgSQL block that catches the error and prints
# `ws_probe:<sqlstate>`. "allowed", "refused with 42501" and "refused for another reason" are three
# distinguishable outcomes, so a typo or a missing privilege cannot be mistaken for the guard firing.
#
# RUN: bash scripts/__verify_db_guard_ws75_76.sh
# Requires docker. It exits non-zero when docker is absent instead of skipping — a skip would report green
# for a proof that never ran. It is deliberately not in scripts/__gates.sh (CI has no container daemon);
# the migration itself is applied by the CI job that runs the whole migration history.
set -uo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="$REPO_ROOT/admin-panel/prisma/migrations"
FLIPS="$MIGRATIONS_DIR/20261112120000_security_finding_flips/migration.sql"
GUARD_75="$MIGRATIONS_DIR/20261120120000_admin_login_stamp_guard/migration.sql"
BACKUP_GRANTS="$MIGRATIONS_DIR/20260912000150_backup_grants/migration.sql"
LEGACY_GRANTS="$MIGRATIONS_DIR/20261120121500_backup_legacy_grants/migration.sql"
DB_ROLES="$REPO_ROOT/admin-panel/prisma/sql/20260820120000_db_roles.sql"
APPLY_SQL="$REPO_ROOT/scripts/__apply_sql.sh"
RESTORE="$REPO_ROOT/scripts/__restore.sh"
IMAGE="postgres:15"

CTN="cms-ws75-76-verify-$$"
OWNER_PASS='owner-not-a-secret'
BACKUP_PASS='backup-not-a-secret'
OP_PASS='operator-not-a-secret'

pass=0
fail=0
RC=0
OUT=""

ok()  { printf '  [ok]   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  [FAIL] %s\n' "$1"; fail=$((fail + 1)); }
die() { printf '[FAIL] %s\n' "$1"; exit 1; }

WORK="$(mktemp -d)"
cleanup() {
  docker rm -f "$CTN" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

command -v docker >/dev/null 2>&1 || die "docker is not on PATH — this proof needs a scratch Postgres container (it does not skip)"
[ -f "$FLIPS" ] || die "missing $FLIPS"
[ -f "$GUARD_75" ] || die "missing $GUARD_75"
[ -f "$BACKUP_GRANTS" ] || die "missing $BACKUP_GRANTS"
[ -f "$LEGACY_GRANTS" ] || die "missing $LEGACY_GRANTS"
[ -f "$DB_ROLES" ] || die "missing $DB_ROLES"
[ -f "$APPLY_SQL" ] || die "missing $APPLY_SQL"
[ -f "$RESTORE" ] || die "missing $RESTORE"

pw_for() {
  case "$1" in
    cms_backup)     printf '%s' "$BACKUP_PASS" ;;
    ws76_operator)  printf '%s' "$OP_PASS" ;;
    *)              printf '%s' "$OWNER_PASS" ;;
  esac
}

# psql_run <role> <sql>: OUT gets stdout+stderr, RC the exit code. -v ON_ERROR_STOP=1 so a failed
# statement is a failed call, and -q so command tags do not pollute scalar reads.
psql_run() {
  local role="$1" sql="$2" pw
  pw="$(pw_for "$role")"
  RC=0
  OUT="$(printf '%s\n' "$sql" | docker exec -i -e PGPASSWORD="$pw" "$CTN" \
        psql -h 127.0.0.1 -U "$role" -d cmsdb -X -q -v ON_ERROR_STOP=1 -tA -f - 2>&1)" || RC=$?
}

psql_file() {
  local role="$1" path="$2" pw
  pw="$(pw_for "$role")"
  RC=0
  OUT="$(docker exec -i -e PGPASSWORD="$pw" "$CTN" \
        psql -h 127.0.0.1 -U "$role" -d cmsdb -X -q -v ON_ERROR_STOP=1 -tA -f - < "$path" 2>&1)" || RC=$?
}

# psql_file_var <role> <path> <name=value>: the bootstrap files take cms_backup_password as a psql
# variable, and a file fed through stdin cannot use :'var' inside a DO $$ body — the files set_config it,
# which is why the variable has to arrive on the command line exactly as __apply_sql.sh passes it.
psql_file_var() {
  local role="$1" path="$2" var="$3" pw
  pw="$(pw_for "$role")"
  RC=0
  OUT="$(docker exec -i -e PGPASSWORD="$pw" "$CTN" \
        psql -h 127.0.0.1 -U "$role" -d cmsdb -X -q -v ON_ERROR_STOP=1 -tA -v "$var" -f - < "$path" 2>&1)" || RC=$?
}

scalar() {
  psql_run "$1" "$2"
  if [ "$RC" -ne 0 ]; then printf 'ERROR:%s' "$OUT"; return 1; fi
  printf '%s' "$OUT" | tail -1
}

# probe_update <role> <set-clause> [prefix-sql]
# Prints `ws_probe:<sqlstate>` to stderr when the UPDATE is refused; prints nothing when it is allowed.
probe_update() {
  local role="$1" set_clause="$2" prefix="${3:-}" sql
  sql="DO \$probe\$
DECLARE _state text;
BEGIN
${prefix}
  BEGIN
    UPDATE public.admins SET ${set_clause} WHERE id = 1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS _state = RETURNED_SQLSTATE;
    RAISE NOTICE 'ws_probe:%', _state;
  END;
END
\$probe\$;"
  psql_run "$role" "$sql"
}

expect_allowed() { # <label> <role> <set-clause> [prefix-sql]
  probe_update "$2" "$3" "${4:-}"
  if [ "$RC" -ne 0 ]; then bad "$1 — the probe could not run: $OUT"; return 1; fi
  case "$OUT" in
    *ws_probe:*) bad "$1 — expected the update to be allowed, got SQLSTATE ${OUT##*ws_probe:}"; return 1 ;;
  esac
  ok "$1 — allowed"
}

expect_refused() { # <label> <role> <set-clause> <sqlstate> [prefix-sql]
  probe_update "$2" "$3" "${5:-}"
  if [ "$RC" -ne 0 ]; then bad "$1 — the probe could not run: $OUT"; return 1; fi
  if printf '%s' "$OUT" | grep -q "ws_probe:$4"; then
    ok "$1 — refused with SQLSTATE $4"
    return 0
  fi
  if printf '%s' "$OUT" | grep -q 'ws_probe:'; then
    bad "$1 — refused, but with the wrong SQLSTATE: $(printf '%s' "$OUT" | sed -n 's/.*ws_probe:\([A-Z0-9]*\).*/\1/p' | head -1)"
    return 1
  fi
  bad "$1 — expected a refusal with SQLSTATE $4, the update was ALLOWED"
}

assert_row() { # <label> <expected authentication|enabled|username|name>
  local got want="$2"
  got="$(scalar cmsuser "SELECT authentication || '|' || enabled::text || '|' || username || '|' || name FROM public.admins WHERE id = 1;")"
  if [ "$got" = "$want" ]; then
    ok "$1 — row is $got"
  else
    bad "$1 — row is '$got', expected '$want'"
  fi
}

expect_query() { # <label> <role> <sql> <expected last output line>
  local got
  psql_run "$2" "$3"
  if [ "$RC" -ne 0 ]; then bad "$1 — the query failed: $OUT"; return 1; fi
  got="$(printf '%s' "$OUT" | tail -1)"
  if [ "$got" = "$4" ]; then ok "$1 — $got"; else bad "$1 — got '$got', expected '$4'"; fi
}

# pg_dump as <role>, whole database, to <outfile>. RC is the exit status; the dump text (or the error) lands
# in the file so a failing dump is readable and a passing one can be grepped for what it must contain.
run_dump() {
  local pw
  pw="$(pw_for "$1")"
  RC=0
  OUT="$(docker exec -e PGPASSWORD="$pw" "$CTN" pg_dump -h 127.0.0.1 -U "$1" -d cmsdb 2>&1)" || RC=$?
  printf '%s' "$OUT" > "$2"
}

printf '== WS-75 / WS-76 database guard proof ==\n'

# ── Scratch server ───────────────────────────────────────────────────────────────────────────────
docker rm -f "$CTN" >/dev/null 2>&1 || true
docker run -d --name "$CTN" \
  -e POSTGRES_USER=cmsuser \
  -e POSTGRES_PASSWORD="$OWNER_PASS" \
  -e POSTGRES_DB=cmsdb \
  "$IMAGE" >/dev/null || die "could not start $IMAGE"

ready=0
for _ in $(seq 1 90); do
  # WHY -h 127.0.0.1: the image's initdb temp server listens on the unix socket only, so a socket
  # probe reports ready while the real server is still starting and every later call races it.
  if docker exec "$CTN" pg_isready -h 127.0.0.1 -U cmsuser -d cmsdb >/dev/null 2>&1 \
     && docker exec -e PGPASSWORD="$OWNER_PASS" "$CTN" psql -h 127.0.0.1 -U cmsuser -d cmsdb -X -tA -c 'SELECT 1' >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  docker logs "$CTN" 2>&1 | tail -20
  die "scratch postgres did not become ready"
fi
printf '  scratch container %s (%s) is ready\n' "$CTN" "$IMAGE"

# ── Schema, actor predicate and admins policies from the committed SQL ──────────────────────────
FUNCS="$(awk '
  /^CREATE OR REPLACE FUNCTION public\.cms_actor/ { emit = 1 }
  emit { print }
  emit && /^  \$\$;$/ { emit = 0 }
' "$FLIPS")"
[ "$(printf '%s\n' "$FUNCS" | grep -c '^CREATE OR REPLACE FUNCTION')" -eq 5 ] \
  || die "expected 5 public.cms_actor* functions in $FLIPS — the extraction no longer matches the file"

POLICY_SQL="$(grep -E '^CREATE POLICY (cms_public_read|cms_actor_write|cms_public_update) ON public\.admins ' "$FLIPS")"
[ "$(printf '%s\n' "$POLICY_SQL" | grep -c '^CREATE POLICY')" -eq 3 ] \
  || die "expected 3 admins policies in $FLIPS — the extraction no longer matches the file"

{
  cat <<'SQL'
-- The admins shape from admin-panel/prisma/schema.prisma, reduced to the columns this proof reads.
CREATE TABLE public.admins (
  id            serial PRIMARY KEY,
  name          varchar NOT NULL,
  username      varchar NOT NULL UNIQUE,
  authentication varchar NOT NULL,
  enabled       boolean NOT NULL,
  last_login_at timestamp(3)
);
INSERT INTO public.admins (name, username, authentication, enabled, last_login_at)
VALUES ('root', 'root', 'red-phase-hash', true, NULL);
SQL
  printf '%s\n' "$FUNCS"
  printf '%s\n' "$POLICY_SQL"
  cat <<'SQL'
-- A schema whose predicate answers TRUE: if the guard resolved its predicate through the caller's
-- search_path, this is the function it would find.
CREATE SCHEMA hostile;
CREATE FUNCTION hostile.cms_actor_is_staff_or_auth() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins FORCE ROW LEVEL SECURITY;
SQL
} > "$WORK/setup-75.sql"

psql_file cmsuser "$WORK/setup-75.sql"
[ "$RC" -eq 0 ] || die "could not build the fixture schema: $OUT"

# ── WS-76 fixture: the pre-fix role state ───────────────────────────────────────────────────────
# WHY the explicit GRANT: this recreates what the bootstrap used to do (`GRANT cmsuser TO cms_backup`) on a
# database that was installed before WS-76. The committed bootstrap files no longer grant it, so a fresh
# install never reaches this state — which is why the revoke has to handle both shapes.
# WHY cms_legacy: pg_dump walks every non-system schema, and this table is the retained permission rollback
# record. It is created empty so the data-only replay below has nothing to conflict with; the dump's LOCK is
# what needs the privilege.
# WHY ws76_operator: no superuser login is left in this cluster by design (scripts/__db_admin.sh documents
# `postgres --single` as the only route), so this role stands in for that privileged, out-of-band session and
# nothing else. It is created before cmsuser is demoted because creating a superuser needs a superuser.
cat > "$WORK/setup-76.sql" <<SQL
CREATE ROLE cms_backup WITH LOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${BACKUP_PASS}';
GRANT cmsuser TO cms_backup;
CREATE ROLE ws76_operator SUPERUSER LOGIN PASSWORD '${OP_PASS}';
CREATE SCHEMA cms_legacy;
CREATE TABLE cms_legacy._legacy_admin_permissions (id integer PRIMARY KEY, permission_all boolean);
SQL
psql_file cmsuser "$WORK/setup-76.sql"
[ "$RC" -eq 0 ] || die "could not create the backup role fixture: $OUT"

# The committed grants, not a paraphrase: SELECT on all tables/sequences and on pg_largeobject(_metadata).
psql_file cmsuser "$BACKUP_GRANTS"
[ "$RC" -eq 0 ] || die "the committed backup grants did not apply: $OUT"

# ── Prod shape: the owner is demoted, so RLS binds it and it has no role-admin power ────────────
psql_run cmsuser "ALTER ROLE cmsuser NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;"
[ "$RC" -eq 0 ] || die "could not demote cmsuser: $OUT"

attrs="$(scalar cmsuser "SELECT rolsuper::text || '|' || rolbypassrls::text FROM pg_roles WHERE rolname = current_user;")"
[ "$attrs" = "false|false" ] || die "cmsuser is not demoted ('$attrs') — a superuser would make every probe below meaningless"

# ── WS-75, RED: no actor, security columns are writable ────────────────────────────────────────
printf '\n-- WS-75 before the guard (the defect)\n'
expect_allowed "no actor: UPDATE authentication" cmsuser "authentication = 'red-phase-hash' || '-tampered'"
assert_row "no actor rewrote the credential hash" "red-phase-hash-tampered|true|root|root"
expect_allowed "no actor: UPDATE enabled" cmsuser "enabled = false"
expect_allowed "no actor: UPDATE username" cmsuser "username = 'root-renamed'"
expect_allowed "no actor: UPDATE name" cmsuser "name = 'root-renamed'"
expect_allowed "no actor: UPDATE last_login_at" cmsuser "last_login_at = now()"

# ── WS-76, RED: migration is withheld, the backup role is owner-equivalent ────────────────────
# WHY this runs before the WS-75 guard is applied: the UPDATE that must succeed here has to be the only thing
# standing between cms_backup and the table, so the pair below differs in the membership and nothing else.
# `last_login_at` is used because it is the column the WS-75 trigger deliberately leaves open, and it is
# still a write to the table — which is the privilege membership conferred.
printf '\n-- WS-76 before the revoke (owner-equivalent backup role)\n'
member="$(scalar cmsuser "SELECT count(*)::text FROM pg_auth_members am JOIN pg_roles g ON g.oid = am.roleid JOIN pg_roles m ON m.oid = am.member WHERE g.rolname = 'cmsuser' AND m.rolname = 'cms_backup';")"
[ "$member" = "1" ] || die "fixture is wrong: cms_backup is not a member of cmsuser ('$member') — every WS-76 case below would be vacuous"

expect_query "cms_backup: SELECT from admins" cms_backup "SELECT count(*)::text FROM public.admins;" "1"
expect_query "cms_backup: table privileges inherited from the owner" cms_backup \
  "SELECT has_table_privilege('cms_backup', 'public.admins', 'SELECT')::text || '|' || has_table_privilege('cms_backup', 'public.admins', 'UPDATE')::text;" \
  "true|true"
expect_allowed "cms_backup: UPDATE admins (owner-equivalent write)" cms_backup "last_login_at = now()"

# DDL is the other half of ownership, and the trigger does not stand in its way.
psql_run cms_backup "ALTER TABLE public.admins ADD COLUMN ws76_ddl_probe integer;"
if [ "$RC" -eq 0 ]; then
  ok "cms_backup: ALTER TABLE admins (owner-equivalent DDL)"
  psql_run cmsuser "ALTER TABLE public.admins DROP COLUMN ws76_ddl_probe;"
  [ "$RC" -eq 0 ] || die "could not undo the DDL probe: $OUT"
else
  bad "cms_backup could not run DDL before the revoke (rc=$RC): $OUT"
fi

run_dump cms_backup "$WORK/dump-before.sql"
if [ "$RC" -ne 0 ]; then
  bad "pg_dump as cms_backup before the revoke failed (rc=$RC): $(tail -3 "$WORK/dump-before.sql")"
elif grep -q 'CREATE TABLE public.admins' "$WORK/dump-before.sql" \
     && grep -q 'CREATE TABLE cms_legacy._legacy_admin_permissions' "$WORK/dump-before.sql"; then
  ok "pg_dump as cms_backup before the revoke — completes, carries admins and the cms_legacy record"
else
  bad "pg_dump as cms_backup before the revoke is missing public.admins or the cms_legacy table"
fi

# ── WS-75, GREEN ───────────────────────────────────────────────────────────────────────────────
printf '\n-- WS-75 after the guard\n'
psql_file cmsuser "$GUARD_75"
[ "$RC" -eq 0 ] || die "the WS-75 migration did not apply: $OUT"

expect_allowed "no actor: UPDATE last_login_at (the login stamp)" cmsuser "last_login_at = now()"

expect_refused "no actor: UPDATE authentication" cmsuser "authentication = 'green-phase-tamper'" 42501
expect_refused "no actor: UPDATE enabled" cmsuser "enabled = true" 42501
expect_refused "no actor: UPDATE username" cmsuser "username = 'tampered'" 42501
expect_refused "no actor: UPDATE name" cmsuser "name = 'tampered'" 42501
assert_row "the refused writes changed nothing" "red-phase-hash-tampered|false|root-renamed|root-renamed"

# The hostile predicate is live — otherwise the refusal below would prove nothing about resolution.
hostile="$(scalar cmsuser "SET search_path = hostile, public; SELECT cms_actor_is_staff_or_auth()::text;")"
[ "$hostile" = "true" ] \
  && ok "a hostile search_path does shadow an unqualified predicate (the control for the next case)" \
  || bad "the hostile predicate answered '$hostile', so the next case proves nothing"

expect_refused "hostile search_path: UPDATE authentication" cmsuser "authentication = 'shadowed'" 42501 \
  "  PERFORM set_config('search_path', 'hostile, public', true);"

# Documented residual: cms.actor is a client-supplied claim, so naming a staff identity passes.
expect_allowed "actor system:cli: UPDATE authentication (WS-78 residual)" cmsuser \
  "authentication = 'cli-actor-hash'" "  PERFORM set_config('cms.actor', 'system:cli', true);"
expect_allowed "actor admin:1: UPDATE enabled (the panel's edit path)" cmsuser \
  "enabled = true" "  PERFORM set_config('cms.actor', 'admin:1', true);"
expect_allowed "actor admin:1: UPDATE authentication (the panel's edit path)" cmsuser \
  "authentication = 'staff-edit-hash'" "  PERFORM set_config('cms.actor', 'admin:1', true);"
assert_row "a named actor still edits security columns" "staff-edit-hash|true|root-renamed|root-renamed"

# The trigger's own definition is the control: BEFORE UPDATE, per row, enabled, pinned search_path.
trigger_def="$(scalar cmsuser "SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = 'public.admins'::regclass AND tgname = 'admins_guard_security_columns';")"
case "$trigger_def" in
  "CREATE TRIGGER admins_guard_security_columns BEFORE UPDATE ON public.admins FOR EACH ROW"*)
    ok "the guard is a BEFORE UPDATE ... FOR EACH ROW trigger" ;;
  *) bad "unexpected trigger definition: '$trigger_def'" ;;
esac

pin="$(scalar cmsuser "SELECT array_to_string(proconfig, ',') FROM pg_proc WHERE oid = 'public.cms_admins_guard_security_columns()'::regprocedure;")"
case "$pin" in
  *"search_path=pg_catalog, public"*) ok "the guard function pins search_path = pg_catalog, public" ;;
  *) bad "the guard function's proconfig is '$pin'" ;;
esac

policy="$(scalar cmsuser "SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admins' AND policyname = 'cms_public_update';")"
[ "$policy" = "1" ] \
  && ok "cms_public_update is still present (the no-actor login stamp depends on it)" \
  || bad "cms_public_update is missing — the login stamp would break instead of the tamper path"

# ── WS-76, GREEN ──────────────────────────────────────────────────────────────────────────────
printf '\n-- WS-76 after the revoke\n'

# The preflight is the bootstrap's own SQL, extracted so this suite exercises the check that ships.
# `migrate deploy` cannot carry it: it connects as the demoted owner, where REVOKE raises 42501.
MEMBERSHIP_SQL="$(sed -n 's/^BACKUP_MEMBERSHIP_SQL="\(.*\)"$/\1/p' "$APPLY_SQL")"
[ -n "$MEMBERSHIP_SQL" ] || die "could not extract BACKUP_MEMBERSHIP_SQL from $APPLY_SQL"

# First: the committed role file as the demoted owner, on a database that still has the membership. It must
# not fail (its handlers turn the refused role changes into NOTICEs) and it must not claim the revoke worked.
psql_file_var cmsuser "$DB_ROLES" "cms_backup_password=$BACKUP_PASS"
if [ "$RC" -eq 0 ]; then
  ok "demoted cmsuser: the committed role file applies without failing (rc=0)"
else
  bad "demoted cmsuser: the role file failed (rc=$RC): $(printf '%s' "$OUT" | head -3)"
fi
expect_query "the bootstrap preflight stops here: cms_backup is still a member" cmsuser "$MEMBERSHIP_SQL" "1"

# Second: the same file through the superuser session its NOTICE names — the fresh-install shape, and the
# operator's one-time route on a legacy database.
psql_file_var ws76_operator "$DB_ROLES" "cms_backup_password=$BACKUP_PASS"
[ "$RC" -eq 0 ] || die "the role file did not apply as a superuser: $OUT"

expect_query "cms_backup is no longer a member of cmsuser" cmsuser "$MEMBERSHIP_SQL" "0"
expect_query "cms_backup keeps BYPASSRLS" cmsuser \
  "SELECT rolbypassrls::text FROM pg_roles WHERE rolname = 'cms_backup';" "true"
expect_query "cms_backup: table privileges after the revoke" cmsuser \
  "SELECT has_table_privilege('cms_backup', 'public.admins', 'SELECT')::text || '|' || has_table_privilege('cms_backup', 'public.admins', 'UPDATE')::text;" \
  "true|false"

expect_query "cms_backup: SELECT from admins after the revoke" cms_backup "SELECT count(*)::text FROM public.admins;" "1"
expect_refused "cms_backup: UPDATE admins after the revoke" cms_backup "last_login_at = now()" 42501

psql_run cms_backup "ALTER TABLE public.admins ADD COLUMN ws76_ddl_probe integer;"
if [ "$RC" -ne 0 ] && printf '%s' "$OUT" | grep -q 'must be owner of table admins'; then
  ok "cms_backup: DDL refused after the revoke — $OUT"
else
  bad "cms_backup could still run DDL after the revoke (rc=$RC): $OUT"
fi

psql_run cms_backup "INSERT INTO public.admins (name, username, authentication, enabled) VALUES ('restore', 'restore', 'x', true);"
if [ "$RC" -ne 0 ] && printf '%s' "$OUT" | grep -q 'permission denied for table admins'; then
  ok "cms_backup: INSERT refused after the revoke — a live restore must not run as the backup role"
else
  bad "cms_backup could insert after the revoke (rc=$RC): $OUT"
fi

# The half the previous change missed: pg_dump walks every non-system schema, and the membership was the only
# privilege that reached cms_legacy. Measured first, so the grant below is not taken on faith.
run_dump cms_backup "$WORK/dump-no-legacy.sql"
if [ "$RC" -ne 0 ] && grep -q '_legacy_admin_permissions' "$WORK/dump-no-legacy.sql"; then
  ok "pg_dump after the revoke fails on cms_legacy until its SELECT is granted — $(tail -1 "$WORK/dump-no-legacy.sql")"
else
  bad "expected the dump to fail on cms_legacy without the grant (rc=$RC): $(tail -3 "$WORK/dump-no-legacy.sql")"
fi

# The committed grant, not a paraphrase — same rule as the policy SQL above.
psql_file cmsuser "$LEGACY_GRANTS"
[ "$RC" -eq 0 ] || die "the committed cms_legacy grant did not apply: $OUT"

# The dump is the reason cms_backup exists: it must complete, with the rows, without the membership.
run_dump cms_backup "$WORK/dump-after.sql"
if [ "$RC" -ne 0 ]; then
  bad "pg_dump as cms_backup after the revoke failed (rc=$RC): $(tail -3 "$WORK/dump-after.sql")"
elif grep -q 'CREATE TABLE public.admins' "$WORK/dump-after.sql" \
     && grep -q 'CREATE TABLE cms_legacy._legacy_admin_permissions' "$WORK/dump-after.sql" \
     && grep -q 'root-renamed' "$WORK/dump-after.sql"; then
  ok "pg_dump as cms_backup after the revoke — completes and carries admins, its rows and cms_legacy"
else
  bad "pg_dump as cms_backup after the revoke is missing a table or its data"
fi

# The shape every fresh install has: demoted owner, no membership. Re-applying the role file must be a no-op
# that grants nothing back — if it re-granted, the role would fail (it cannot) and the preflight would say so.
psql_file_var cmsuser "$DB_ROLES" "cms_backup_password=$BACKUP_PASS"
if [ "$RC" -eq 0 ] && [ "$(scalar cmsuser "$MEMBERSHIP_SQL")" = "0" ]; then
  ok "re-run as the demoted owner with no membership — no-op, and nothing was re-granted"
else
  bad "the re-run should be a no-op with no membership, got rc=$RC: $OUT"
fi

# ── WS-76: a live restore without the membership (owner + RLS window) ─────────────────────────
printf '\n-- WS-76 live restore as the owner, RLS suspended (the path scripts/__restore.sh ships)\n'

# The window's functions are extracted from the shipped script, so a change to the DISABLE/ENABLE/FORCE
# statements or to the trap changes what this suite runs. They are evaluated in this shell (a function and
# the snapshot it captures are one scope) with the docker-exec contract the script uses, against this
# container. The names are the script's own and nothing else here defines them.
RLS_BLOCK="$(sed -n '/^# >>> WS-76 live RLS window/,/^# <<< WS-76 live RLS window/p' "$RESTORE")"
[ -n "$RLS_BLOCK" ] || die "could not extract the WS-76 live RLS window from $RESTORE"

CONTAINER_DB="$CTN"
POSTGRES_USER_VAL="cmsuser"
POSTGRES_DB_VAL="cmsdb"
POSTGRES_PASSWORD_VAL="$OWNER_PASS"
DB_ACTOR_SYSTEM_MIGRATION='-c cms.actor=system:migration'
log_info() { printf '    %s\n' "$*"; }
log_warn() { printf '    WARN: %s\n' "$*" >&2; }
log_die()  { printf '    FAIL: %s\n' "$*" >&2; return 1; }
docker_exec_db() {
  local _pass="$1"; shift
  local -a _fwd=()
  while (( $# )) && [[ "$1" == *=* ]]; do _fwd+=(-e "$1"); shift; done
  docker exec -e PGPASSWORD="$_pass" "${_fwd[@]}" "$@"
}
eval "$RLS_BLOCK"

RC=0
OUT="$(docker exec -e PGPASSWORD="$BACKUP_PASS" "$CTN" \
  pg_dump -h 127.0.0.1 -U cms_backup -d cmsdb -Fc -f /tmp/ws76-live.dump 2>&1)" || RC=$?
if [ "$RC" -eq 0 ]; then
  ok "pg_dump -Fc as cms_backup after the revoke — the archive the restore replays"
else
  die "pg_dump -Fc as cms_backup failed (rc=$RC): $OUT"
fi

psql_run cmsuser "TRUNCATE public.admins;"
[ "$RC" -eq 0 ] || die "could not empty public.admins for the replay: $OUT"

# CONTROL: the same replay as the owning role with RLS on must be refused — otherwise the pass below proves
# nothing about the window. This is the failure the old script avoided by holding a bypassing role.
RC=0
OUT="$(docker exec -e PGPASSWORD="$OWNER_PASS" "$CTN" \
  pg_restore -h 127.0.0.1 -U cmsuser -d cmsdb --data-only -Fc /tmp/ws76-live.dump 2>&1)" || RC=$?
if [ "$RC" -ne 0 ] && printf '%s' "$OUT" | grep -q 'row-level security'; then
  ok "control: the owner replay with RLS on is refused — $(printf '%s' "$OUT" | grep -o 'row-level security[^,]*' | head -1)"
else
  bad "expected the owner replay to be refused by RLS, got rc=$RC: $(printf '%s' "$OUT" | head -2)"
fi
expect_query "the refused replay restored nothing" cmsuser "SELECT count(*)::text FROM public.admins;" "0"

if live_rls_off > "$WORK/rls-off.log" 2>&1; then
  ok "the shipped window suspends RLS on the public tables — $(grep -c 'RLS suspended' "$WORK/rls-off.log") announcement"
else
  bad "live_rls_off failed: $(tail -3 "$WORK/rls-off.log")"
fi
expect_query "the window really turned RLS off on admins" cmsuser \
  "SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.admins'::regclass;" "false"

RC=0
OUT="$(docker exec -e PGPASSWORD="$OWNER_PASS" "$CTN" \
  pg_restore -h 127.0.0.1 -U cmsuser -d cmsdb --data-only -Fc /tmp/ws76-live.dump 2>&1)" || RC=$?
if [ "$RC" -eq 0 ]; then
  ok "the owner replay lands with RLS suspended (rc=0)"
else
  bad "the owner replay failed inside the window (rc=$RC): $(printf '%s' "$OUT" | head -3)"
fi
expect_query "the row is back in the FORCE-RLS table" cmsuser "SELECT count(*)::text FROM public.admins;" "1"
assert_row "the restored row is the one the dump carried" "staff-edit-hash|true|root-renamed|root-renamed"
expect_query "the data-only replay carries no ENABLE, so RLS is still off after it" cmsuser \
  "SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.admins'::regclass;" "false"

if live_rls_back > "$WORK/rls-back.log" 2>&1; then
  ok "the shipped window puts ENABLE + FORCE back — $(grep -c 'RLS restored' "$WORK/rls-back.log") announcement"
else
  bad "live_rls_back failed: $(tail -3 "$WORK/rls-back.log")"
fi
expect_query "admins is ENABLE + FORCE again after the window" cmsuser \
  "SELECT relrowsecurity::text || '|' || relforcerowsecurity::text FROM pg_class WHERE oid = 'public.admins'::regclass;" "true|true"
expect_query "no public table was left with ENABLE but not FORCE" cmsuser \
  "SELECT count(*)::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity;" "0"

# The restored database is still guarded: the re-enabled FORCE policy does not restore the WS-75 hole.
# It runs here, while the restored row exists — after the TRUNCATE below the trigger would never fire and
# an "allowed" answer would only mean UPDATE matched nothing.
expect_refused "after the restore: an actor-less UPDATE is still refused" cmsuser \
  "authentication = 'post-restore-tamper'" 42501

# The failure path: the replay dies after the window opened. The script installs the same EXIT trap, so the
# table must come back FORCE even though the run exited non-zero before reaching the explicit re-enable.
psql_run cmsuser "TRUNCATE public.admins;"
[ "$RC" -eq 0 ] || die "could not empty public.admins for the trap case: $OUT"
# The same trap the live path installs, in a subshell that opens the window and dies before the explicit
# re-enable. The shell's exit status must stay non-zero and the table must still come back FORCE.
(
  trap 'live_rls_back || true' EXIT
  live_rls_off >/dev/null 2>&1 || exit 1
  exit 1
)
trap_rc=$?
if [ "$trap_rc" -ne 0 ]; then
  ok "a replay that dies inside the window exits non-zero (rc=$trap_rc)"
else
  bad "the simulated failed replay returned 0 — the trap case would be vacuous"
fi
expect_query "the EXIT trap put ENABLE + FORCE back after the failure" cmsuser \
  "SELECT relrowsecurity::text || '|' || relforcerowsecurity::text FROM pg_class WHERE oid = 'public.admins'::regclass;" "true|true"

# And the shipped live path has no bypassing restore role left: the trap is armed and pg_restore runs as the
# owner. A future edit that reintroduces `RESTORE_ROLE=cms_backup` fails here, not in production.
if grep -q "trap 'live_rls_back || true' EXIT" "$RESTORE" && ! grep -q 'RESTORE_ROLE=' "$RESTORE"; then
  ok "restore: the live path arms the RLS trap and connects as the owner (no bypassing restore role)"
else
  bad "restore: expected the RLS trap and no RESTORE_ROLE override in $RESTORE"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
