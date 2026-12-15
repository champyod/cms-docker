#!/usr/bin/env bash
# tests/test_db_sync_rust.sh — pin what `cms-db sync` runs itself: the role bootstrap (which role files,
# with which `-v` values, then the grants and the catalog proof), the migration history the Rust set owns
# (the bookkeeping read, the DDL, the baseline that records the set as applied), and the permission seed
# whose tool it resolves — in that order, and with `make`, `scripts/__apply_sql.sh` and
# `scripts/__seed_permissions.sh` never executed.
#
# WHY stubs: every real step mutates a live database — role DDL, migration DDL and the permission seed —
# which this gate must not touch. `docker` is stubbed, so what is asserted is the decision the binary
# makes: which call, in which order, with which argv and which SQL on stdin.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly DB_BIN="${REPO_ROOT}/backend/target/debug/cms-db"
readonly SQL_SRC="${REPO_ROOT}/admin-panel/prisma/sql"
readonly MIGRATIONS_DIR="${REPO_ROOT}/backend/crates/cms-migrate/migrations"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SANDBOXES=()
cleanup() { rm -rf "${SANDBOXES[@]+"${SANDBOXES[@]}"}"; }
trap cleanup EXIT

# --- the binary under test ---------------------------------------------------
newer_source() {
  find "${REPO_ROOT}/backend/crates/cms-cli" "${REPO_ROOT}/backend/crates/cms-migrate" \
    -name '*.rs' -newer "${DB_BIN}" -print -quit 2>/dev/null
}

ensure_binary() {
  if [[ -x "${DB_BIN}" ]] && [[ -z "$(newer_source)" ]]; then
    return 0
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    printf 'FAIL: cargo not found, and %s is missing or older than its sources\n' "${DB_BIN}" >&2
    exit 1
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -p cms-cli --bin cms-db --quiet ) || exit 1
  [[ -x "${DB_BIN}" ]] || { printf 'FAIL: %s was not built\n' "${DB_BIN}" >&2; exit 1; }
}

# --- stubs -------------------------------------------------------------------
# docker logs one line per call — the index, then one field per argument — plus the secret *names* it saw
# in its environment, so the log itself is never the leak. It then answers the scenario the caller
# exported and captures the SQL a psql call pipes in.
install_stubs() {
  cat > "${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
seq=1
if [[ -f "$STUB_SEQ" ]]; then
  seq=$(( $(cat "$STUB_SEQ") + 1 ))
fi
printf '%s\n' "$seq" > "$STUB_SEQ"
printf '%s' "$seq" >> "$STUB_CALLS"
for arg in "$@"; do
  printf '\t%s' "$arg" >> "$STUB_CALLS"
done
printf '\n' >> "$STUB_CALLS"
printf '%s\tenv%s%s\n' "$seq" "${PGPASSWORD:+ PGPASSWORD}" "${DATABASE_URL:+ DATABASE_URL}" >> "$STUB_ENV"
joined=" $* "
case "$joined" in
  *" ps --format "*)
    IFS=':' read -r -a names <<< "${STUB_NAMES:-cms-database:cms-admin-panel-next}"
    for name in "${names[@]}"; do printf '%s\n' "$name"; done
    exit 0
    ;;
  *" test -f "*"/prisma/seed-permissions.ts"*) exit "${STUB_PRESENT_RC:-0}" ;;
  *" command -v "*)                            exit "${STUB_TOOL_RC:-0}" ;;
  *" --version"*)                             exit "${STUB_PROBE_RC:-0}" ;;
  *" prisma/seed-permissions.ts"*)            exit "${STUB_SEED_RC:-0}" ;;
  *" inspect -f "*)                           printf '%s\n' "${STUB_IMAGE:-}"; exit 0 ;;
  *" image ls "*)                             printf '%s\n' "${STUB_IMAGE_LS:-}"; exit 0 ;;
  *" run --rm "*)                             exit "${STUB_SEED_RC:-0}" ;;
  *" -f - "*)
    cat > "${STUB_STDIN}/${seq}"
    exit "${STUB_APPLY_RC:-0}"
    ;;
  *" -q "*)
    cat > "${STUB_STDIN}/${seq}"
    exit "${STUB_MIGRATE_RC:-0}"
    ;;
  *" pg_auth_members "*)
    printf '%s\n' "${STUB_MEMBERSHIP:-0}"
    exit "${STUB_MEMBERSHIP_RC:-0}"
    ;;
  *"to_regclass('public._prisma_migrations')"*)
    printf '%s\n' "${STUB_BASELINE:-f}"
    exit "${STUB_BASELINE_RC:-0}"
    ;;
  *" rolsuper "*)
    printf '%s\n' "${STUB_ROLSUPER:-t}"
    exit "${STUB_ROLSUPER_RC:-0}"
    ;;
  *" SELECT 1"*) exit "${STUB_SUPERUSER_RC:-0}" ;;
  *" -tA "*)
    cat > "${STUB_STDIN}/${seq}"
    printf '%s\n' "${STUB_APPLIED:-}"
    exit "${STUB_APPLIED_RC:-0}"
    ;;
esac
exit 0
STUB
  cat > "${SB}/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_MAKE_LOG:-/dev/null}"
exit 0
STUB
  chmod +x "${SB}/bin/docker" "${SB}/bin/make"
}

# --- fixtures ----------------------------------------------------------------
new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/bin" "${SB}/scripts" "${SB}/stdin" "${SB}/admin-panel/prisma/sql"
  install_stubs
  cp "${SQL_SRC}"/*.sql "${SB}/admin-panel/prisma/sql/"

  # Every path the shell used to exec: a run that reaches one writes a marker.
  for script in __apply_sql.sh __seed_permissions.sh __resolve_tool.sh __owner_url.sh __admin_container.sh; do
    cat > "${SB}/scripts/${script}" <<'MARKER'
#!/usr/bin/env bash
printf '%s ran\n' "$(basename "$0")" >> "$(dirname "$0")/../script-marker"
MARKER
    chmod +x "${SB}/scripts/${script}"
  done
  cat > "${SB}/expected-grant" <<'GRANTS'
GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cmsuser IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cmsuser IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_owner IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_migrator IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_migrator IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
GRANTS
  : > "${SB}/calls"
  : > "${SB}/env"
  : > "${SB}/make.log"
}

write_env() {
  cat > "${SB}/.env" <<'ENV'
POSTGRES_DB="cmsdb"
POSTGRES_USER="cmsuser"
POSTGRES_PASSWORD="secretpass"
POSTGRES_PORT=5432
POSTGRES_BACKUP_PASSWORD="backuppass"
ADMIN_LOGIN_PASSWORD="loginpass"
ADMIN_READ_PASSWORD="readpass"
ADMIN_SECURITY_PASSWORD="securitypass"
ADMIN_MIGRATE_PASSWORD="migratepass"
ENV
}

# Runs the binary in the throwaway tree with the stubs first on PATH. Scenario behaviour comes from the
# STUB_* variables the caller exported. Leaves RC and OUT (both streams merged).
run_sync() {
  ( cd "${SB}" && PATH="${SB}/bin:${PATH}" \
      STUB_CALLS="${SB}/calls" STUB_ENV="${SB}/env" STUB_SEQ="${SB}/seq" STUB_STDIN="${SB}/stdin" \
      STUB_MAKE_LOG="${SB}/make.log" \
      "${DB_BIN}" sync ) >"${SB}/stdout" 2>"${SB}/stderr"
  RC=$?
  OUT="$(cat "${SB}/stdout" "${SB}/stderr")"
}

# --- assertions ---------------------------------------------------------------
has() {
  if grep -Fq -- "$2" <<<"$OUT"; then ok "$1"; else no "$1 (missing: $2)"; fi
}
hasnt() {
  if grep -Fq -- "$2" <<<"$OUT"; then no "$1 (present: $2)"; else ok "$1"; fi
}
stream_is() { # <label> <expected-file>
  if cmp -s "${SB}/stdout" "$2"; then
    ok "$1"
  else
    no "$1"
    diff -u "$2" "${SB}/stdout" | head -20
  fi
}
digest() { sha256sum "$1" | cut -d' ' -f1; }
same_file() { # <label> <captured> <expected>
  if [[ "$(digest "$2")" == "$(digest "$3")" ]]; then
    ok "$1"
  else
    no "$1"
    printf '       expected %s\n       captured %s\n' "$(digest "$3")" "$(digest "$2")"
  fi
}
env_of() { sed -n "${1}p" "${SB}/env"; }
row_of() { sed -n "${1}p" "${SB}/calls"; }
row_has() { # <label> <row> <fragment>
  if grep -Fq -- "$3" <<<"$(row_of "$2")"; then
    ok "$1"
  else
    no "$1"
    printf '       call %s was: %s\n' "$2" "$(row_of "$2")"
  fi
}
row_hasnt() { # <label> <row> <fragment>
  if grep -Fq -- "$3" <<<"$(row_of "$2")"; then
    no "$1"
    printf '       call %s was: %s\n' "$2" "$(row_of "$2")"
  else
    ok "$1"
  fi
}
call_count() { wc -l < "${SB}/calls" | tr -d ' '; }

# The bootstrap's own rule, written from scripts/__apply_sql.sh: a file is applied when it carries
# CREATE ROLE or the superuser-only header, and an active RLS policy keeps it out unless it is the role
# catalog. Emits the skip lines the run must print, then the applied list through APPLIED.
selection() {
  local applied=() name f
  while IFS= read -r f; do
    name="$(basename "$f")"
    if ! grep -q "CREATE ROLE" "$f" \
      && ! grep -qE '^--[[:space:]]*superuser-only([[:space:]]|$)' "$f"; then
      printf '[INFO] skipping non-role file %s\n' "admin-panel/prisma/sql/$name"
      continue
    fi
    if [[ "$name" != "20260820110000_generated_roles.sql" ]] \
      && grep -v '^\s*--' "$f" \
        | grep -qE "CREATE POLICY|ENABLE ROW LEVEL SECURITY|FORCE ROW LEVEL SECURITY"; then
      printf '[INFO] skipping RLS-related file %s (contains active RLS policy)\n' \
        "admin-panel/prisma/sql/$name"
      continue
    fi
    applied+=("$name")
  done < <(find "${SQL_SRC}" -maxdepth 1 -type f -name '*.sql' | sort)
  APPLIED=("${applied[@]}")
}

# The bootstrap as the run must print it, up to the point where the scenarios diverge.
bootstrap_stream() {
  selection
  printf '[INFO] applying %d role SQL file(s) to cmsdb via cms-database as postgres (bootstrap)...\n' \
    "${#APPLIED[@]}"
  local name
  for name in "${APPLIED[@]}"; do
    printf '[INFO] → admin-panel/prisma/sql/%s\n' "$name"
  done
  printf '%s\n' \
    "[INFO] granting cms_backup read access on every public table and sequence, whichever role owns it..." \
    "[INFO] cms_backup holds no membership in cmsuser (WS-76: the backup role is SELECT-only)." \
    "[INFO] role bootstrap complete."
}

# Asserts the bootstrap's calls — the container check, the superuser probe, one apply per role file with
# all five `-v` values, the grants and the catalog query — and leaves NEXT on the first resolve call.
bootstrap_calls() {
  row_has "call 1 sees the database container running" 1 $'\tps\t--format\t{{.Names}}'
  row_has "call 2 proves a local postgres superuser before the role DDL" 2 \
    $'\texec\t-u\tpostgres\t-i\tcms-database\tpsql\t-U\tpostgres\t-d\tcmsdb\t-tAc\tSELECT 1'
  local prefix=$'\texec\t-u\tpostgres\t-i\tcms-database\tpsql\t-U\tpostgres\t-d\tcmsdb'
  local expected="${prefix}"\
$'\t-v\tON_ERROR_STOP=1\t-v\tcms_backup_password=backuppass\t-v\tadmin_login_password=loginpass'\
$'\t-v\tadmin_read_password=readpass\t-v\tadmin_security_password=securitypass'\
$'\t-v\tadmin_migrate_password=migratepass\t-f\t-'
  local call=3 name
  for name in "${APPLIED[@]}"; do
    row_has "call ${call} applies ${name} as postgres with all five role passwords" "$call" "$expected"
    same_file "call ${call} carries ${name} verbatim" "${SB}/stdin/${call}" "${SQL_SRC}/${name}"
    call=$((call + 1))
  done
  row_has "call ${call} grants cms_backup read access on every table and sequence" "$call" \
    "${prefix}"$'\t-v\tON_ERROR_STOP=1\t-f\t-'
  row_hasnt "call ${call} carries no role password" "$call" "password="
  same_file "call ${call} carries the grant heredoc" "${SB}/stdin/${call}" "${SB}/expected-grant"
  MEMBERSHIP_CALL=$((call + 1))
  row_has "call ${MEMBERSHIP_CALL} then reads pg_auth_members — the catalog decides" "$MEMBERSHIP_CALL" \
    $'\t-X\t-tA\t-v\tON_ERROR_STOP=1\t-c\tSELECT count(*) FROM pg_auth_members'
  NEXT=$((call + 2))
}

# The three steps that must never be delegated again.
common_assertions() {
  if [[ -s "${SB}/make.log" ]]; then
    no "nothing shells out to make (saw: $(tr '\n' ' ' < "${SB}/make.log"))"
  else
    ok "nothing shells out to make — no make prisma-sync"
  fi
  if [[ -e "${SB}/script-marker" ]]; then
    no "no shell script runs (saw: $(tr '\n' ' ' < "${SB}/script-marker"))"
  else
    ok "scripts/__apply_sql.sh, __resolve_tool.sh and __seed_permissions.sh never run"
  fi
  if grep -Fq 'PGPASSWORD=' "${SB}/calls"; then
    no "no PGPASSWORD= value is ever an argv element"
  else
    ok "no PGPASSWORD= value is ever an argv element"
  fi
  if grep -Fq 'secretpass' "${SB}/calls" "${SB}/env"; then
    no "POSTGRES_PASSWORD reaches no argv or log"
  else
    ok "POSTGRES_PASSWORD reaches no argv or log"
  fi
  local script
  for script in __apply_sql.sh __seed_permissions.sh __resolve_tool.sh; do
    if grep -Fq "${script}" "${SB}/calls"; then
      no "no call names scripts/${script}"
    else
      ok "no call names scripts/${script}"
    fi
  done
  if grep -Fq 'prisma-sync' "${SB}/calls"; then
    no "no call reaches make prisma-sync"
  else
    ok "no call reaches make prisma-sync"
  fi
}

# The resolve calls that pick the container's own tool, before any host tool is probed: the admin
# container is resolved exactly as scripts/__admin_container.sh resolves it, then asked whether it is up.
resolve_calls() {
  local first=$1
  row_has "call ${first} resolves which admin container may be exec'd into" "$first" \
    $'\tps\t--format\t{{.Names}}'
  row_has "call $((first + 1)) checks that container is actually running" "$((first + 1))" \
    $'\tps\t--format\t{{.Names}}'
  row_has "call $((first + 2)) asks whether /app carries the seed file" "$((first + 2))" \
    $'\texec\tcms-admin-panel-next\ttest\t-f\t/app/prisma/seed-permissions.ts'
  row_has "call $((first + 3)) probes the container's own tsx, with the seed file in its cwd" \
    "$((first + 3))" \
    "cd '/app' 2>/dev/null && [ -f 'prisma/seed-permissions.ts' ] && /app/node_modules/.bin/tsx --version"
}

ensure_binary

# --- 1. a database with no schema at all --------------------------------------
printf '\n== a fresh database: bootstrap, then both Rust migrations, then the seed ==\n'
new_sandbox
write_env
run_sync
if [[ "$RC" -eq 0 ]]; then ok "the run exits 0"; else no "the run exits 0 (got ${RC})"; fi
{
  printf '%s\n' "Synchronizing Admin Panel schema via the Rust migration set..."
  bootstrap_stream
  printf '%s\n' \
    "  Permission seed: /app/node_modules/.bin/tsx prisma/seed-permissions.ts (cwd /app, container)" \
    "Checking if baseline is needed (P3005 mitigation)..." \
    "Baseline not needed (empty DB or already migrated)" \
    "Running the Rust migration set (owner credentials)..." \
    "Seeding permission groups and permissions..."
} > "${SB}/expected"
stream_is "the steps print in the recipe's order, header first" "${SB}/expected"
has "the header names the Rust migration set" \
  "Synchronizing Admin Panel schema via the Rust migration set..."
hasnt "no line claims Prisma Migrate still runs" "Prisma Migrate"
hasnt "no line claims prisma migrate deploy still runs" "prisma migrate deploy"
hasnt "no line names a Prisma CLI resolution" "  Prisma CLI:"
hasnt "no line names a Prisma schema path" "  Migration history:"
bootstrap_calls
resolve_calls "${NEXT}"
BASELINE_CALL=$((NEXT + 4))
row_has "call ${BASELINE_CALL} asks the shell's P3005 question as cmsuser" "${BASELINE_CALL}" \
  $'\tpsql\t-U\tcmsuser\t-d\tcmsdb\t-tAc\tSELECT (to_regclass'
row_has "call ${BASELINE_CALL} keeps the shell's baseline query text" "${BASELINE_CALL}" \
  "(SELECT 1 FROM information_schema.tables WHERE table_schema='public'))"
row_has "call ${BASELINE_CALL} names PGPASSWORD without a value" "${BASELINE_CALL}" \
  $'\texec\t-e\tPGPASSWORD\t-i\tcms-database'
if grep -Fq 'env PGPASSWORD' <<<"$(env_of "${BASELINE_CALL}")"; then
  ok "call ${BASELINE_CALL} travels with PGPASSWORD in the docker client's environment"
else
  no "call ${BASELINE_CALL} travels with PGPASSWORD in the docker client's environment"
fi
READ_CALL=$((BASELINE_CALL + 1))
row_has "call ${READ_CALL} reads the Rust bookkeeping as the owner role" "${READ_CALL}" \
  $'\tpsql\t-U\tcms_platform_migrator\t-d\tcmsdb\t-v\tON_ERROR_STOP=1\t-tA'
if grep -Fq 'SELECT version FROM _cms_migrations;' "${SB}/stdin/${READ_CALL}"; then
  ok "the bookkeeping read creates the table cms-migrate creates, then selects the versions"
else
  no "the bookkeeping read creates the table cms-migrate creates, then selects the versions"
fi
FIRST_MIGRATION=$((READ_CALL + 1))
row_has "call ${FIRST_MIGRATION} applies the first migration as the owner role" "${FIRST_MIGRATION}" \
  $'\tpsql\t-U\tcms_platform_migrator\t-d\tcmsdb\t-v\tON_ERROR_STOP=1\t-q'
{ printf 'BEGIN;\n'; cat "${MIGRATIONS_DIR}/0000_roles.sql"; \
  printf "\nINSERT INTO _cms_migrations (version) VALUES ('0000_roles');\nCOMMIT;\n"; } \
  > "${SB}/expected-migration"
same_file "call ${FIRST_MIGRATION} carries 0000_roles.sql inside one transaction" \
  "${SB}/stdin/${FIRST_MIGRATION}" "${SB}/expected-migration"
{ printf 'BEGIN;\n'; cat "${MIGRATIONS_DIR}/0001_core_schema.sql"; \
  printf "\nINSERT INTO _cms_migrations (version) VALUES ('0001_core_schema');\nCOMMIT;\n"; } \
  > "${SB}/expected-migration-2"
same_file "call $((FIRST_MIGRATION + 1)) carries 0001_core_schema.sql inside one transaction" \
  "${SB}/stdin/$((FIRST_MIGRATION + 1))" "${SB}/expected-migration-2"
SEED_CONTAINER_CALL=$((FIRST_MIGRATION + 2))
row_has "call ${SEED_CONTAINER_CALL} resolves the admin container again for the seed" \
  "${SEED_CONTAINER_CALL}" $'\tps\t--format\t{{.Names}}'
SEED_CALL=$((SEED_CONTAINER_CALL + 1))
row_has "call ${SEED_CALL} runs the resolved container tool against the owner URL" "${SEED_CALL}" \
  $'\texec\t-e\tDATABASE_URL=postgresql://cms_platform_migrator:migratepass@database:5432/cmsdb'\
$'\tcms-admin-panel-next\tsh\t-lc'
row_has "call ${SEED_CALL} runs the seed in the resolved directory" "${SEED_CALL}" \
  "cd /app && /app/node_modules/.bin/tsx prisma/seed-permissions.ts"
if [[ "$(call_count)" -eq "$SEED_CALL" ]]; then
  ok "the seed is the last call, nothing follows it"
else
  no "the seed is the last call, nothing follows it (got $(call_count) calls)"
  cat "${SB}/calls"
fi
common_assertions

# --- 2. a database Prisma already built ---------------------------------------
printf '\n== a database that already holds the Prisma-built schema: the set is recorded, not re-created ==\n'
new_sandbox
write_env
export STUB_BASELINE=t STUB_APPLIED=$'0000_roles\n0001_core_schema'
run_sync
unset STUB_BASELINE STUB_APPLIED
if [[ "$RC" -eq 0 ]]; then ok "the run exits 0"; else no "the run exits 0 (got ${RC})"; fi
has "the baseline is announced as the set being recorded" \
  "Baseline needed — recording the Rust migration set as applied..."
hasnt "the empty-database sentence is not printed" "Baseline not needed"
MARK_CALL=$((NEXT + 5))
row_has "call ${MARK_CALL} records the baseline as the owner role" "${MARK_CALL}" \
  $'\tpsql\t-U\tcms_platform_migrator\t-d\tcmsdb\t-v\tON_ERROR_STOP=1\t-q'
if grep -Fq "('0000_roles'), ('0001_core_schema') ON CONFLICT DO NOTHING;" \
  "${SB}/stdin/${MARK_CALL}"; then
  ok "the baseline marks every version in the set as applied, idempotently"
else
  no "the baseline marks every version in the set as applied, idempotently"
  head -3 "${SB}/stdin/${MARK_CALL}"
fi
if grep -Fq 'BEGIN;' "${SB}"/stdin/* 2>/dev/null; then
  no "no migration DDL runs on a database that already holds the schema"
else
  ok "no migration DDL runs on a database that already holds the schema"
fi
if [[ "$(call_count)" -eq $((MARK_CALL + 3)) ]]; then
  ok "the run ends with the bookkeeping read, the seed's container lookup and the seed"
else
  no "the run ends with the bookkeeping read, the seed's container lookup and the seed (got $(call_count) calls)"
  cat "${SB}/calls"
fi
common_assertions

# --- 3. cms_backup is still the owner's member --------------------------------
printf '\n== cms_backup still a member of cmsuser: the bootstrap refuses, nothing migrates ==\n'
new_sandbox
write_env
export STUB_MEMBERSHIP=1
run_sync
unset STUB_MEMBERSHIP
if [[ "$RC" -eq 1 ]]; then ok "the run exits 1"; else no "the run exits 1 (got ${RC})"; fi
has "the catalog refusal names WS-76" "cms_backup is still a member of cmsuser (WS-76)"
has "the make target's refusal follows it" "REFUSED: role bootstrap failed"
hasnt "the bootstrap is not reported complete" "[INFO] role bootstrap complete."
hasnt "the baseline check never starts" "Checking if baseline is needed"
hasnt "no seed is announced" "Permission seed:"
bootstrap_calls
if [[ "$(call_count)" -eq "${MEMBERSHIP_CALL}" ]]; then
  ok "the catalog query is the last call"
else
  no "the catalog query is the last call (got $(call_count) calls)"
  cat "${SB}/calls"
fi
common_assertions

# --- 4. the database container is not running --------------------------------
printf '\n== the database container is not running: the bootstrap refuses before any query ==\n'
new_sandbox
write_env
export STUB_NAMES=cms-admin-panel-next
run_sync
unset STUB_NAMES
if [[ "$RC" -eq 1 ]]; then ok "the run exits 1"; else no "the run exits 1 (got ${RC})"; fi
has "the refusal names the container" \
  "[FAIL] database container 'cms-database' is not running — cannot bootstrap roles"
has "the refusal says what the role bootstrap gates" \
  "(prisma-sync will not migrate without a proven cms_backup role)"
hasnt "no role file is applied" "[INFO] applying"
if [[ "$(call_count)" -eq 1 ]]; then
  ok "only the container check ran"
else
  no "only the container check ran (got $(call_count) calls)"
  cat "${SB}/calls"
fi
common_assertions

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
