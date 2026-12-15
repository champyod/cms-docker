#!/usr/bin/env bash
# tests/test_db_migrate_verify_rust.sh — pin what `cms-db migrate`'s guarded run does: it runs
# `make cms-init` then `make prisma-sync` itself (the script's own `run_step` framing and its `[FAIL]`
# sentence), and then the verify half — the `== [verify] ==` header and the verdict — is printed by
# the Rust `cms_cli::db::migrate` over a TCP connection as the migrator role.
#
# WHY stubs: every real path needs a live container and mutates a database. `docker` and `make` are
# stubbed, so what is asserted is the decision the binary makes: which make targets it runs, in
# which order, with which framing, which verdict sentence and which exit code.
# The verdict mapping itself (marker, short history, RLS gap, query error) is unit-tested in Rust
# (`cargo test -p cms-cli`, `db::migrate::verify::tests`), because a passing TCP probe would need a
# fake server speaking the postgres wire protocol.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly DB_BIN="${REPO_ROOT}/backend/target/debug/cms-db"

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
# docker answers the preconditions the binary asks (version, containers, database exists) and logs
# every call with one field per argument. make logs its targets. Neither touches a real database.
install_stubs() {
  cat > "${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$STUB_CALLS"
case " $* " in
  *" --version "*) echo "Docker version stub"; exit 0 ;;
  *" inspect -f "*) echo "true"; exit 0 ;;
  *" inspect "*) exit 0 ;;
  *" pg_database "*) printf '1\n'; exit 0 ;;
esac
exit 0
STUB
  cat > "${SB}/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_MAKE_LOG:-/dev/null}"
if [[ "${1:-}" == "${STUB_FAIL_TARGET:-}" ]]; then exit 1; fi
exit 0
STUB
  chmod +x "${SB}/bin/docker" "${SB}/bin/make"
}

# --- fixtures ----------------------------------------------------------------
new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/bin"
  install_stubs
  cat > "${SB}/config.toml" <<'TOML'
[core]
ACTIVE_DATABASE = "default"

[db_default]
POSTGRES_DB = "cmsdb"
TOML
  : > "${SB}/calls"
  : > "${SB}/make.log"
  mkdir -p "${SB}/scripts"
}

write_env() { # <admin_migrate_password>
  cat > "${SB}/.env" <<ENV
POSTGRES_DB="cmsdb"
POSTGRES_USER="cmsuser"
POSTGRES_PASSWORD="secretpass"
POSTGRES_PORT=5432
POSTGRES_PORT_EXTERNAL=59999
ADMIN_MIGRATE_PASSWORD="$1"
ENV
}

# Runs `cms-db migrate` in the throwaway tree with the stubs first on PATH. Leaves RC, OUT and the two
# streams separately.
run_migrate() {
  ( cd "${SB}" && PATH="${SB}/bin:${PATH}" \
      STUB_CALLS="${SB}/calls" STUB_MAKE_LOG="${SB}/make.log" STUB_FAIL_TARGET="${STUB_FAIL_TARGET:-}" \
      CMS_REPO_ROOT="${SB}" CONFIRM_DB_MIGRATE=yes "${DB_BIN}" migrate ) \
      >"${SB}/stdout" 2>"${SB}/stderr"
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
stdout_has() {
  if grep -Fq -- "$2" "${SB}/stdout"; then ok "$1"; else no "$1 (missing on stdout: $2)"; fi
}
stderr_has() {
  if grep -Fq -- "$2" "${SB}/stderr"; then ok "$1"; else no "$1 (missing on stderr: $2)"; fi
}
stream_is() { # <label> <expected-file>
  if cmp -s "${SB}/stdout" "$2"; then
    ok "$1"
  else
    no "$1"
    diff -u "$2" "${SB}/stdout" | head -20
  fi
}

ensure_binary

# --- 1. the guarded run: the binary runs both make steps, then prints the verify block ----
printf '\n== the guarded run: make cms-init then make prisma-sync, then == [verify] == and the verdict ==\n'
new_sandbox
write_env migratepass
run_migrate
if [[ "$RC" -eq 1 ]]; then ok "the run exits 1 (the dead port cannot answer probe 1)"; else no "the run exits 1 (got ${RC})"; fi
if [[ "$(cat "${SB}/make.log")" == $'cms-init\nprisma-sync' ]]; then
  ok "make runs cms-init then prisma-sync, in that order"
else
  no "make runs cms-init then prisma-sync, in that order (saw: $(cat "${SB}/make.log"))"
fi
has "the cms-init step is framed in the script's wording" "== [cms-init (base schema)] =="
has "the cms-init step reports OK" "[INFO] cms-init (base schema) OK"
has "the prisma-sync step is framed in the script's wording" "== [prisma-sync (roles, migration history, RLS, permissions)] =="
has "the prisma-sync step reports OK" "[INFO] prisma-sync (roles, migration history, RLS, permissions) OK"
stdout_has "the binary prints == [verify] == itself" "== [verify] =="
stderr_has "the marker refusal is the verdict (dead port, probe 1 unanswered)" \
  '[FAIL] "cmsdb" is missing the base schema marker or has no applied Prisma migrations recorded in _prisma_migrations. Re-run '"'"'make prisma-sync'"'"' and inspect its output.'
if [[ "$(grep -c '== \[verify\] ==' "${SB}/stdout")" -eq 1 ]]; then
  ok "exactly one == [verify] == block is printed"
else
  no "exactly one == [verify] == block is printed (got $(grep -c '== \[verify\] ==' "${SB}/stdout"))"
fi
if grep -Fq '== [verify] ==' "${SB}/stderr"; then
  no "the == [verify] == header goes to stdout, not stderr"
else
  ok "the == [verify] == header goes to stdout, not stderr"
fi

# --- 2. the preconditions still run before the make steps ------------------------------
printf '\n== the preconditions: the binary refuses before any make step runs ==\n'
new_sandbox
write_env migratepass
rm -f "${SB}/.env"
run_migrate
if [[ "$RC" -eq 1 ]]; then ok "a missing .env exits 1"; else no "a missing .env exits 1 (got ${RC})"; fi
has "the missing .env refusal names ./cms config sync" "./cms config sync"
if [[ -s "${SB}/make.log" ]]; then
  no "make never runs when .env is missing"
else
  ok "make never runs when .env is missing"
fi

# --- 3. no migrator address: the verify block is not printed ---------------------------
printf '\n== no migrator address and no DATABASE_URL: the verify block cannot be printed ==\n'
new_sandbox
write_env ""
run_migrate
if [[ "$RC" -eq 1 ]]; then ok "the run exits 1 when no address resolves"; else no "the run exits 1 when no address resolves (got ${RC})"; fi
hasnt "without an address the verify block is not printed" "== [verify] =="
if [[ "$(cat "${SB}/make.log")" == $'cms-init\nprisma-sync' ]]; then
  ok "both make steps still ran before the verify half gave up"
else
  no "both make steps still ran before the verify half gave up (saw: $(cat "${SB}/make.log"))"
fi

# --- 4. DATABASE_URL wins and the address the binary would build is the migrator role ----
printf '\n== DATABASE_URL is honoured: a dead endpoint there is the one probed ==\n'
new_sandbox
write_env migratepass
( cd "${SB}" && DATABASE_URL='postgresql://cms_platform_migrator:migratepass@127.0.0.1:59998/cmsdb?sslmode=disable' \
    PATH="${SB}/bin:${PATH}" STUB_CALLS="${SB}/calls" STUB_MAKE_LOG="${SB}/make.log" \
    CMS_REPO_ROOT="${SB}" CONFIRM_DB_MIGRATE=yes "${DB_BIN}" migrate ) \
    >"${SB}/stdout" 2>"${SB}/stderr"
RC=$?
OUT="$(cat "${SB}/stdout" "${SB}/stderr")"
if [[ "$RC" -eq 1 ]]; then ok "with DATABASE_URL set the dead endpoint still refuses at probe 1"; else no "with DATABASE_URL set the dead endpoint still refuses at probe 1 (got ${RC})"; fi
stdout_has "the verify block is printed with DATABASE_URL set" "== [verify] =="
stderr_has "the probe-1 refusal is the same sentence" "is missing the base schema marker"

# --- 5. the verify block has one author: the Rust verify half ------------------------
printf '\n== the verify block has one author: the Rust verify half ==\n'
new_sandbox
write_env migratepass
run_migrate
if [[ -d "${SB}/scripts" && -n "$(ls -A "${SB}/scripts")" ]]; then
  no "nothing is handed a script under scripts/ during the guarded run (scripts/ holds: $(ls -A "${SB}/scripts"))"
else
  ok "nothing is handed a script under scripts/ during the guarded run"
fi
if grep -Fq 'verify_migrated' "${SB}/calls" "${SB}/make.log"; then
  no "no docker or make call is the shell verify"
else
  ok "no docker or make call is the shell verify"
fi

# --- 6. a failed make step stops the run with the script's sentence ------------------
printf '\n== a failing make step: the [FAIL] sentence, exit 1, no verify block ==\n'
new_sandbox
write_env migratepass
export STUB_FAIL_TARGET=prisma-sync
run_migrate
unset STUB_FAIL_TARGET
if [[ "$RC" -eq 1 ]]; then ok "a failed prisma-sync exits 1"; else no "a failed prisma-sync exits 1 (got ${RC})"; fi
if [[ "$(cat "${SB}/make.log")" == $'cms-init\nprisma-sync' ]]; then
  ok "cms-init ran first and prisma-sync was the one that failed"
else
  no "cms-init ran first and prisma-sync was the one that failed (saw: $(cat "${SB}/make.log"))"
fi
stderr_has "the failure sentence names make prisma-sync, the database and PARTIALLY" \
  '[FAIL] "make prisma-sync" failed — cmsdb may be PARTIALLY migrated. Re-run after fixing the error; both steps are idempotent.'
hasnt "a failed make step never reaches the verify block" "== [verify] =="
hasnt "a failed make step does not report prisma-sync OK" "[INFO] prisma-sync (roles, migration history, RLS, permissions) OK"

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
