#!/usr/bin/env bash
# tests/test_db_init_rust.sh — pin what `cms-db init` runs itself: the connectivity probe, the password
# sync the probe falls back to, the `contests` check, the two Rust migrations and the Admin UI patch, in
# that order, with the password never on a command line and `scripts/__cms-db-init.sh` never executed.
#
# WHY stubs: every real step is DDL against a live database, which this gate must not touch. `docker` is
# stubbed, so what is asserted is the decision the binary makes — which call, in which order, with which
# SQL on stdin — rather than what postgres does with it.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly DB_BIN="${REPO_ROOT}/backend/target/debug/cms-db"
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
# docker logs one line per call — the index, then one field per argument — plus the secrets it saw in its
# environment, as bare names: a value in this log would make the log itself the leak. It then answers the
# scenario the caller exported, and captures the stdin body a migration or the patch call pipes in.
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
printf '%s\tenv%s%s%s\n' "$seq" \
  "${PGPASSWORD:+ PGPASSWORD}" "${CMS_DB_PWD:+ CMS_DB_PWD}" "${CMS_DB_USER:+ CMS_DB_USER}" >> "$STUB_ENV"
form=patch
case " $* " in
  *" bash "*)           form=sync ;;
  *ON_ERROR_STOP*)      form=migrate ;;
  *information_schema*) form=schema_check ;;
  *" -c SELECT 1 "*)    form=probe ;;
esac
case "$form" in
  probe)        exit "${STUB_PROBE_RC:-0}" ;;
  sync)         exit "${STUB_SYNC_RC:-0}" ;;
  schema_check) printf '%s\n' "${STUB_CONTESTS:-}"; exit "${STUB_CONTESTS_RC:-0}" ;;
  migrate|patch)
    cat > "${STUB_STDIN}/${seq}"
    if [[ "$form" == "migrate" ]]; then exit "${STUB_MIGRATE_RC:-0}"; fi
    exit "${STUB_PATCH_RC:-0}"
    ;;
esac
exit "${STUB_PATCH_RC:-0}"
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
  mkdir -p "${SB}/bin" "${SB}/scripts" "${SB}/stdin"
  install_stubs
  cp "${REPO_ROOT}/scripts/__fix_db_schema.sql" "${SB}/scripts/"
  cat > "${SB}/scripts/__cms-db-init.sh" <<'MARKER'
#!/usr/bin/env bash
printf 'scripts/__cms-db-init.sh ran\n' >> "$(dirname "$0")/../db-init-marker"
MARKER
  chmod +x "${SB}/scripts/__cms-db-init.sh"
  : > "${SB}/calls"
  : > "${SB}/env"
  : > "${SB}/make.log"
}

write_env() { # <db> <user> <password>
  cat > "${SB}/.env" <<EOF
POSTGRES_DB="$1"
POSTGRES_USER="$2"
POSTGRES_PASSWORD="$3"
POSTGRES_PORT=5432
EOF
}

# Runs the binary in the throwaway tree with the stubs first on PATH. Scenario behaviour comes from the
# STUB_* variables the caller exported. Leaves RC and OUT (both streams merged).
run_init() {
  ( cd "${SB}" && PATH="${SB}/bin:${PATH}" \
      STUB_CALLS="${SB}/calls" STUB_ENV="${SB}/env" STUB_SEQ="${SB}/seq" STUB_STDIN="${SB}/stdin" \
      STUB_MAKE_LOG="${SB}/make.log" \
      "${DB_BIN}" init ) >"${SB}/stdout" 2>"${SB}/stderr"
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
    diff -u "$2" "${SB}/stdout" | head -12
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
row_of() { sed -n "${1}p" "${SB}/calls"; }
env_of() { sed -n "${1}p" "${SB}/env"; }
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

# Every assertion that must hold whatever the run did.
common_assertions() {
  if grep -Fq 'PGPASSWORD=' "${SB}/calls"; then
    no "no PGPASSWORD= value is ever an argv element"
  else
    ok "no PGPASSWORD= value is ever an argv element"
  fi
  if grep -Fq 'secretpass' "${SB}/calls" "${SB}/env"; then
    no "the password value reaches no argv or log"
  else
    ok "the password value reaches no argv or log"
  fi
  if grep -Fq 'env PGPASSWORD' "${SB}/env"; then
    ok "the password travels in the docker client's environment"
  else
    no "the password travels in the docker client's environment"
  fi
  if grep -Fq 'cms-log-service' "${SB}/calls" || grep -Fq 'cmsInitDB' "${SB}/calls"; then
    no "docker exec on cms-log-service cmsInitDB never happens"
  else
    ok "docker exec on cms-log-service cmsInitDB never happens"
  fi
  if [[ -e "${SB}/db-init-marker" ]]; then
    no "scripts/__cms-db-init.sh is never executed"
  else
    ok "scripts/__cms-db-init.sh is never executed"
  fi
  if [[ -s "${SB}/make.log" ]]; then
    no "nothing shells out to make"
  else
    ok "nothing shells out to make"
  fi
}

ensure_binary

# --- 1. a fresh database ------------------------------------------------------
printf '\n== a fresh database: probe, no contests, 0000 then 0001, then the patch ==\n'
new_sandbox
write_env cmsdb cmsuser secretpass
run_init
if [[ "$RC" -eq 0 ]]; then ok "the run exits 0"; else no "the run exits 0 (got ${RC})"; fi
cat > "${SB}/expected" <<'EOF'
[INFO] Database Maintenance: Starting robust initialization...
[INFO] Checking database connectivity...
[INFO] Database connection verified.
[INFO] CMS Core Schema not found. Applying the Rust migration set...
[INFO] Applying Admin UI schema patches...
[INFO] Database Maintenance: Complete.
EOF
stream_is "the six lines print in that order, with the operator's schema sentence" "${SB}/expected"
hasnt "no INFO line names cmsInitDB any more" "cmsInitDB"
if [[ "$(call_count)" -eq 5 ]]; then
  ok "exactly five docker calls"
else
  no "exactly five docker calls (got $(call_count))"
  cat "${SB}/calls"
fi
row_has "call 1 is the connectivity probe against cmsdb as cmsuser" 1 \
  $'\t-i\tcms-database\tpsql\t-U\tcmsuser\t-d\tcmsdb\t-c\tSELECT 1'
row_has "call 2 is the contests table check" 2 \
  "information_schema.tables WHERE table_name = 'contests'"
row_has "call 3 applies SQL through psql" 3 $'\t-v\tON_ERROR_STOP=1\t-q'
same_file "call 3 carries 0000_roles.sql verbatim" "${SB}/stdin/3" "${MIGRATIONS_DIR}/0000_roles.sql"
same_file "call 4 carries 0001_core_schema.sql verbatim" "${SB}/stdin/4" "${MIGRATIONS_DIR}/0001_core_schema.sql"
same_file "call 5 carries scripts/__fix_db_schema.sql verbatim" "${SB}/stdin/5" "${SB}/scripts/__fix_db_schema.sql"
common_assertions

# --- 2. the core schema is already there -------------------------------------
printf '\n== a database that already holds contests: no migration, the patch still applies ==\n'
new_sandbox
write_env cmsdb cmsuser secretpass
export STUB_CONTESTS=1
run_init
unset STUB_CONTESTS
if [[ "$RC" -eq 0 ]]; then ok "the run exits 0"; else no "the run exits 0 (got ${RC})"; fi
has "the detected schema is announced, without naming cmsInitDB" "[INFO] CMS Core Schema detected. Skipping schema creation."
hasnt "the missing-schema sentence is not announced" "[INFO] CMS Core Schema not found."
hasnt "no INFO line names cmsInitDB any more" "cmsInitDB"
if [[ "$(call_count)" -eq 3 ]]; then
  ok "three calls: probe, table check, patch"
else
  no "three calls: probe, table check, patch (got $(call_count))"
  cat "${SB}/calls"
fi
row_hasnt "no migration is applied" 3 'ON_ERROR_STOP'
same_file "call 3 carries scripts/__fix_db_schema.sql verbatim" "${SB}/stdin/3" "${SB}/scripts/__fix_db_schema.sql"
common_assertions

# --- 3. the probe fails and the password sync worked -------------------------
printf '\n== a failed probe: the password sync runs, then the flow continues ==\n'
new_sandbox
write_env cmsdb cmsuser secretpass
export STUB_PROBE_RC=1 STUB_CONTESTS=1
run_init
unset STUB_PROBE_RC STUB_CONTESTS
if [[ "$RC" -eq 0 ]]; then ok "the run exits 0"; else no "the run exits 0 (got ${RC})"; fi
has "the fallback is announced on stderr" "[WARN] Authentication failed or DB unreachable. Attempting password sync..."
hasnt "the sync is not reported as failed" "[WARN] Automatic password sync failed."
hasnt "the probe is not reported as verified" "[INFO] Database connection verified."
row_has "call 2 hands both extra values over by name only" 2 \
  $'\t-e\tPGPASSWORD\t-e\tCMS_DB_PWD\t-e\tCMS_DB_USER\t-i\tcms-database\tbash\t-c\t'
row_has "call 2 is the script's ALTER USER command" 2 \
  "psql -v pwd=\"\$CMS_DB_PWD\" -v dbuser=\"\$CMS_DB_USER\" -U \"\$CMS_DB_USER\" -d postgres"
row_has "call 2 carries the ALTER USER statement" 2 "ALTER USER"
row_has "call 2 carries the password interpolation" 2 "WITH PASSWORD"
if grep -Fq -- 'env PGPASSWORD CMS_DB_PWD CMS_DB_USER' <<<"$(env_of 2)"; then
  ok "call 2 saw all three values in its environment"
else
  no "call 2 saw all three values in its environment (got '$(env_of 2)')"
fi
common_assertions

# --- 4. the probe fails and the sync failed too ------------------------------
printf '\n== a failed probe and a failed sync: both warnings, and the flow still continues ==\n'
new_sandbox
write_env cmsdb cmsuser secretpass
export STUB_PROBE_RC=1 STUB_SYNC_RC=1 STUB_CONTESTS=1
run_init
unset STUB_PROBE_RC STUB_SYNC_RC STUB_CONTESTS
if [[ "$RC" -eq 0 ]]; then ok "the run still exits 0"; else no "the run still exits 0 (got ${RC})"; fi
has "the fallback is announced" "[WARN] Authentication failed or DB unreachable. Attempting password sync..."
has "the failed sync is announced" "[WARN] Automatic password sync failed. If this is a fresh install, this is normal. Continuing to schema check."
has "the flow reached the patch step" "[INFO] Applying Admin UI schema patches..."
has "the flow completed" "[INFO] Database Maintenance: Complete."

# --- 5. the patch fails ------------------------------------------------------
printf '\n== a patch that fails: the refusal, exit 1 ==\n'
new_sandbox
write_env cmsdb cmsuser secretpass
export STUB_PATCH_RC=1
run_init
unset STUB_PATCH_RC
if [[ "$RC" -eq 1 ]]; then ok "the run exits 1"; else no "the run exits 1 (got ${RC})"; fi
has "the failure is named" "[FAIL] Failed to apply __fix_db_schema.sql"
hasnt "the run is not reported complete" "[INFO] Database Maintenance: Complete."
common_assertions

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
