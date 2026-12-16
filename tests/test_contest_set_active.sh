#!/usr/bin/env bash
# tests/test_contest_set_active.sh — pin the behaviour of `cms-contest` (cms_cli::contest).
#
# WHY stubs: the real path writes contests.is_active in the database, and refuses while a service
# registry row decides what is served. docker and make are stubbed, so what is asserted is the
# decision the binary makes — which SQL it issues, what it refuses, and that it touches nothing
# else. The switch is answered by the Rust `cms-contest`; `scripts/__contest_set_active.sh` is gone.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
CONTEST_BIN="${REPO_ROOT}/backend/target/debug/cms-contest"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

# --- the binary under test ---------------------------------------------------
newer_source() {
  find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "${CONTEST_BIN}" -print -quit 2>/dev/null
}

ensure_binary() {
  if [[ -x "${CONTEST_BIN}" ]] && [[ -z "$(newer_source)" ]]; then
    return 0
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    printf 'FAIL: cargo not found, and %s is missing or older than its sources\n' "${CONTEST_BIN}" >&2
    exit 1
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-contest ) || exit 1
  [[ -x "${CONTEST_BIN}" ]] || { printf 'FAIL: %s was not built\n' "${CONTEST_BIN}" >&2; exit 1; }
}

ensure_binary

SANDBOXES=()
cleanup() { rm -rf "${SANDBOXES[@]+'${SANDBOXES[@]}'}"; }
trap cleanup EXIT

# Sandbox holding a fake .env and stubbed docker/make/cms. The binary reads the tree named by
# CMS_REPO_ROOT, so the sandbox is that tree.
new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/bin"

  cat > "${SB}/.env" <<'ENV'
POSTGRES_USER=cmsuser
POSTGRES_PASSWORD=testpass
POSTGRES_DB=cmsdb
ENV

  # `./cms config sync` is the Rust verb; nothing in this command calls it, so the stub
  # only records that it was never reached.
  cat > "${SB}/cms" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "sync" >> "${STUB_SYNC_LOG:-/dev/null}"
exit 0
STUB

  # docker stub: `ps` prints the containers the PS file lists; `exec ... psql -c <sql>`
  # records every statement and its full argv (PGPASSWORD=<value> would show as
  # PGPASSWORD=<SECRET-IN-ARGV>), and answers the queries the command issues from the SQL it
  # is handed. STUB_BOUND is what a registry holding a contest-bound server answers with.
  cat > "${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
if [[ "${1:-}" == "ps" ]]; then cat "${STUB_PS:-/dev/null}"; exit 0; fi
if [[ "${1:-}" == "exec" ]]; then
  sql="" prev="" line=""
  for a in "$@"; do
    [[ "$prev" == "-c" ]] && sql="$a"
    case "$a" in PGPASSWORD=*) line+=" PGPASSWORD=<SECRET-IN-ARGV>" ;; *) line+=" $a" ;; esac
    prev="$a"
  done
  printf '%s\n' "$line" >> "${STUB_ARGV_LOG:-/dev/null}"
  printf '%s\n' "$sql" >> "${STUB_SQL_LOG:-/dev/null}"
  case "$sql" in
    *to_regclass*)                if [[ "${STUB_TABLE:-t}" == "-" ]]; then printf '\n'; else printf '%s\n' "${STUB_TABLE:-t}"; fi ;;
    *"FROM services WHERE role"*) printf '%s\n' "${STUB_BOUND:-}" ;;
    *"WHERE id = 3"*)             printf '%s\n' "${STUB_COUNT_3:-1}" ;;
    *"WHERE id = 99"*)            printf '0\n' ;;
    *"WHERE is_active"*)          printf '%s\n' "${STUB_ACTIVE:-}" ;;
    *"UPDATE contests"*)          printf 'UPDATE 1\n' ;;
    *)                            printf '\n' ;;
  esac
  exit 0
fi
exit 0
STUB

  cat > "${SB}/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_MAKE_LOG:-/dev/null}"
exit 0
STUB

  chmod +x "${SB}/cms" "${SB}/bin/docker" "${SB}/bin/make"
  : > "${SB}/sync.log"
  : > "${SB}/make.log"
  : > "${SB}/sql.log"
  : > "${SB}/argv.log"
  printf '%s\n' cms-database cms-contest-web-server > "${SB}/ps.txt"
}

# Runs the binary inside the sandbox with the stubs on PATH; prints its exit code.
run_bin() { # <args...>
  ( cd "${SB}" && PATH="${SB}/bin:${PATH}" CMS_REPO_ROOT="${SB}" \
      STUB_PS="${SB}/ps.txt" STUB_SYNC_LOG="${SB}/sync.log" STUB_MAKE_LOG="${SB}/make.log" \
      STUB_SQL_LOG="${SB}/sql.log" STUB_ARGV_LOG="${SB}/argv.log" \
      STUB_ACTIVE="${STUB_ACTIVE:-}" STUB_BOUND="${STUB_BOUND:-}" \
      STUB_TABLE="${STUB_TABLE:-t}" STUB_COUNT_3="${STUB_COUNT_3:-1}" \
      "${CONTEST_BIN}" "$@" ) >"${SB}/out" 2>&1
  echo $?
}

sql_has() { grep -qF -- "$1" "${SB}/sql.log" 2>/dev/null; }

# --- 1. activating a different contest clears the others, then flags it, and nothing else -----
new_sandbox
code="$(run_bin 3)"
[[ "$code" == "0" ]] && ok "activates an existing contest (exit 0)" || no "activates an existing contest (exit ${code})"
sql_has "UPDATE contests SET is_active = false WHERE is_active AND id <> 3" && ok "clears the rows that are not the target" || no "did not clear the other rows"
sql_has "UPDATE contests SET is_active = true WHERE id = 3" && ok "flags the target row" || no "did not flag the target row"
[[ -s "${SB}/make.log" ]] && no "restarted something" || ok "restarts nothing"
[[ -s "${SB}/sync.log" ]] && no "regenerated config" || ok "regenerates nothing"

# --- 1b. the psql argv: every exec carries the actor and the password by NAME only ------------
if grep -q -- '-e PGPASSWORD -e PGOPTIONS' "${SB}/argv.log"; then
  ok "every docker exec names PGPASSWORD and PGOPTIONS as -e variables"
else
  no "the docker exec argv does not carry -e PGPASSWORD -e PGOPTIONS: $(head -1 "${SB}/argv.log")"
fi
if grep -q 'PGPASSWORD=<SECRET-IN-ARGV>' "${SB}/argv.log"; then
  no "the password reached the docker argv"
else
  ok "the password never reaches the docker argv"
fi
if grep -q -- '-tA -v ON_ERROR_STOP=1 -c' "${SB}/argv.log"; then
  ok "psql runs with -tA -v ON_ERROR_STOP=1 -c"
else
  no "psql argv lacks -tA -v ON_ERROR_STOP=1 -c"
fi

# --- 2. the already-active id is a no-op --------------------------------------------------
new_sandbox
STUB_ACTIVE=3
code="$(run_bin 3)"
[[ "$code" == "0" ]] && ok "already-active id exits 0" || no "already-active id exits ${code}"
grep -q "already active" "${SB}/out" && ok "already-active id reports no change" || no "already-active id reports no change"
sql_has "UPDATE contests" && no "rewrote the flag it already named" || ok "issues no UPDATE for the active id"
STUB_ACTIVE=""

# --- 3. an id no contest carries is refused with no write --------------------------------
new_sandbox
code="$(run_bin 99)"
[[ "$code" != "0" ]] && ok "refuses an unknown contest id" || no "refuses an unknown contest id"
sql_has "UPDATE contests" && no "refused id must not write" || ok "refused id writes nothing"

# --- 4. a non-numeric id is refused ------------------------------------------------------
new_sandbox
code="$(run_bin abc)"
[[ "$code" != "0" ]] && ok "refuses a non-numeric id" || no "refuses a non-numeric id"
grep -q "invalid contest id 'abc'" "${SB}/out" && ok "names the invalid id" || no "names the invalid id"

# --- 5. a missing argument prints usage and fails ----------------------------------------
new_sandbox
code="$(run_bin)"
[[ "$code" != "0" ]] && ok "missing id fails" || no "missing id fails"
grep -q "Usage:" "${SB}/out" && ok "missing id prints the usage" || no "missing id prints the usage"

# --- 6. a row that names a contest outranks the flag, so the write is refused ------------
new_sandbox
STUB_BOUND="cms-contest-web-server -> contest 8"
code="$(run_bin 3)"
[[ "$code" != "0" ]] && ok "refuses while a registry row decides" || no "refuses while a registry row decides"
grep -q "cms-contest-web-server -> contest 8" "${SB}/out" && ok "names the rows that decide" || no "names the rows that decide"
sql_has "UPDATE contests" && no "refused write must not happen" || ok "refused write writes nothing"
STUB_BOUND=""

# --- 7. with no contests table the command refuses before any other query ----------------
new_sandbox
STUB_TABLE="-"
code="$(run_bin 3)"
[[ "$code" != "0" ]] && ok "refuses a database with no contests table" || no "refuses a database with no contests table"
grep -q "has no contests table yet" "${SB}/out" && ok "says the contests table is missing" || no "says the contests table is missing"
STUB_TABLE="t"

# --- 8. a missing .env, an empty password and a stopped container are preconditions ------
new_sandbox
rm -f "${SB}/.env"
code="$(run_bin 3)"
[[ "$code" != "0" ]] && ok "refuses a missing .env" || no "refuses a missing .env"
grep -q ".env not found" "${SB}/out" && ok "names the missing .env" || no "names the missing .env"

new_sandbox
printf 'POSTGRES_USER=cmsuser\nPOSTGRES_PASSWORD=\nPOSTGRES_DB=cmsdb\n' > "${SB}/.env"
code="$(run_bin 3)"
[[ "$code" != "0" ]] && ok "refuses an empty password" || no "refuses an empty password"
grep -q "POSTGRES_PASSWORD is empty or missing" "${SB}/out" && ok "names the empty password" || no "names the empty password"

new_sandbox
printf '%s\n' cms-contest-web-server > "${SB}/ps.txt"
code="$(run_bin 3)"
[[ "$code" != "0" ]] && ok "refuses a database container that is not running" || no "refuses a database container that is not running"
grep -q "is not running" "${SB}/out" && ok "names the stopped container" || no "names the stopped container"

# --- 9. the verb word is optional: the shim drops it, a bare call may keep it ------------
new_sandbox
code="$(run_bin set-active 3)"
[[ "$code" == "0" ]] && ok "cms-contest set-active 3 accepts the verb word" || no "cms-contest set-active 3 accepts the verb word"

printf '\n== summary ==\npass: %d  fail: %d\n' "${pass}" "${fail}"
[[ "${fail}" -eq 0 ]] && echo "ALL PASS" || echo "FAILURES"
[[ "${fail}" -eq 0 ]]
