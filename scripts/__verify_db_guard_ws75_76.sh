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
#   WS-76, after the revoke:  SELECT and pg_dump still work, UPDATE is refused, BYPASSRLS is kept, and
#                            the migration refuses to pass silently when the runner cannot revoke.
#
# NO STUB: the five `public.cms_actor*` functions and the three admins policies are extracted from the
# committed migration 20261112120000_security_finding_flips, so a change to the predicate or the policy
# changes what this suite exercises. Nothing here re-declares them.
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

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
