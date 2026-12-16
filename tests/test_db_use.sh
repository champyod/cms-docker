#!/usr/bin/env bash
# tests/test_db_use.sh — pin the profile switch `cms-db use <name>` performs.
#
# WHY stubs: the real path reads config.toml, runs config sync and restarts docker
# stacks. config sync and docker/make are stubbed, so what is asserted is the
# decision the binary makes and the config mutation it writes. The switch is answered
# by the Rust `cms-db` (cms_cli::db::r#use); `scripts/__db_use.sh` is gone.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DB_BIN="${REPO_ROOT}/backend/target/debug/cms-db"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

# --- the binary under test ---------------------------------------------------
newer_source() {
  find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "${DB_BIN}" -print -quit 2>/dev/null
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

ensure_binary

SANDBOXES=()
cleanup() { rm -rf "${SANDBOXES[@]+"${SANDBOXES[@]}"}"; }
trap cleanup EXIT

new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/scripts" "${SB}/bin"
  # `./cms config sync` is the Rust verb the shim routes; the stub records that the
  # switch ran it, without touching a real backend. `STUB_SYNC_CODE` fails it.
  cat > "${SB}/cms" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_SYNC_LOG:-/dev/null}"
if [[ "${1:-} ${2:-}" == "config sync" && "${STUB_SYNC_CODE:-0}" != 0 ]]; then exit "${STUB_SYNC_CODE}"; fi
exit 0
STUB
  cat > "${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  ps)
    if [[ "${STUB_PS:-}" == *" "* ]]; then printf '%s\n' ${STUB_PS}; else printf '%s\n' "${STUB_PS:-}"; fi
    ;;
  exec) printf '%s' "${STUB_PSQL-1}" ;;
esac
exit 0
STUB
  cat > "${SB}/bin/make" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_MAKE_LOG:-/dev/null}"
if [[ "${1:-}" == "${STUB_MAKE_FAIL:-none}" ]]; then exit 3; fi
exit 0
STUB
  chmod +x "${SB}/cms" "${SB}/bin/docker" "${SB}/bin/make"
  : > "${SB}/sync.log"
  : > "${SB}/make.log"
}

write_config() { # <active>
  cat > "${SB}/config.toml" <<EOF
[core]
ACTIVE_DATABASE = "$1"

[db_default]
POSTGRES_DB = "cmsdb"

[db_evaluate]
POSTGRES_DB = "cmsdb_evaluate"
EOF
}

# The binary answers `use` in the tree `CMS_REPO_ROOT` names, spawning <tree>/cms for
# `config sync` and `make` from it.
run_use() {
  OUT="$(cd "${SB}" && PATH="${SB}/bin:${PATH}" CMS_REPO_ROOT="${SB}" \
    STUB_SYNC_LOG="${SB}/sync.log" STUB_MAKE_LOG="${SB}/make.log" \
    STUB_SYNC_CODE="${STUB_SYNC_CODE:-0}" STUB_PS="${STUB_PS:-}" STUB_PSQL="${STUB_PSQL-1}" \
    STUB_MAKE_FAIL="${STUB_MAKE_FAIL:-none}" \
    "${DB_BIN}" use "$@" 2>&1)"
  RC=$?
}

has() { if printf '%s\n' "$OUT" | grep -Fq -- "$2"; then ok "$1"; else no "$1 (missing: $2)"; fi; }
active() { awk '/^\[core\]/{c=1} /^\[/ && !/^\[core\]/{c=0} c && /^ACTIVE_DATABASE/{print; exit}' "${SB}/config.toml"; }

printf '\n== a name that cannot be used is refused ==\n'
new_sandbox
write_config default
run_use
if [[ "$RC" -eq 1 ]]; then ok "a missing name is refused"; else no "a missing name is refused (got ${RC})"; fi
has "and prints usage" "Usage:"

new_sandbox
write_config default
run_use "bad name"
if [[ "$RC" -eq 1 ]]; then ok "an invalid profile name is refused"; else no "an invalid profile name is refused (got ${RC})"; fi
has "and names the invalid value" "invalid profile name"

new_sandbox
write_config default
run_use nope
if [[ "$RC" -eq 1 ]]; then ok "an unknown profile is refused"; else no "an unknown profile is refused (got ${RC})"; fi
has "and names the missing section" "no [db_nope] section"
has "and lists what exists" "default"

printf '\n== a valid switch rewrites ACTIVE_DATABASE and syncs ==\n'
new_sandbox
write_config default
run_use evaluate
if [[ "$RC" -eq 0 ]]; then ok "a valid switch exits 0"; else no "a valid switch exits 0 (got ${RC})"; fi
if [[ "$(active)" == 'ACTIVE_DATABASE = "evaluate"' ]]; then ok "ACTIVE_DATABASE now names the profile"; else no "ACTIVE_DATABASE now names the profile (got '$(active)')"; fi
has "and reports the rewrite" 'ACTIVE_DATABASE set to "evaluate"'
if grep -q . "${SB}/sync.log"; then ok "config sync ran"; else no "config sync ran"; fi

printf '\n== an already-active profile changes nothing ==\n'
new_sandbox
write_config default
run_use default
if [[ "$RC" -eq 0 ]]; then ok "re-selecting the active profile exits 0"; else no "re-selecting the active profile exits 0 (got ${RC})"; fi
has "and says no change is needed" "already"

printf '\n== running stacks are restarted, idle hosts are not ==\n'
new_sandbox
write_config default
run_use evaluate >/dev/null 2>&1
has "with nothing running it says so" "No running CMS stacks"
if [[ -s "${SB}/make.log" ]]; then no "it runs no make when nothing is up"; else ok "it runs no make when nothing is up"; fi

new_sandbox
write_config default
export STUB_PS="cms-database"
run_use evaluate
unset STUB_PS
has "with a running stack it restarts" "Restarting affected stacks"
if grep -qx "core" "${SB}/make.log"; then ok "it recreates the core stack"; else no "it recreates the core stack (got '$(tr '\n' ' ' < "${SB}/make.log")')"; fi

printf '\n== the whole restart set runs in the scripts order ==\n'
new_sandbox
write_config default
export STUB_PS="cms-database cms-admin-panel-next cms-contest-web-server cms-worker-1 cms-monitor"
run_use evaluate
unset STUB_PS
if [[ "$(tr '\n' ',' < "${SB}/make.log")" == "core,infra,admin,contest,worker," ]]; then
  ok "every affected stack is restarted core, infra, admin, contest, worker"
else
  no "stack order (got '$(tr '\n' ' ' < "${SB}/make.log")')"
fi

printf '\n== a failed config sync stops the switch and says so ==\n'
new_sandbox
write_config default
export STUB_SYNC_CODE=1
run_use evaluate
unset STUB_SYNC_CODE
if [[ "$RC" -eq 1 ]]; then ok "a failed config sync exits 1"; else no "a failed config sync exits 1 (got ${RC})"; fi
has "and names the profile already written" 'ACTIVE_DATABASE is now "evaluate" in config.toml'

printf '\n== a failed make stops the switch with make exit code ==\n'
new_sandbox
write_config default
export STUB_PS="cms-database cms-admin-panel-next cms-monitor" STUB_MAKE_FAIL="admin"
run_use evaluate
unset STUB_PS STUB_MAKE_FAIL
if [[ "$RC" -eq 3 ]]; then ok "make failure propagates its exit code"; else no "make failure propagates its exit code (got ${RC})"; fi
if [[ "$(tr '\n' ' ' < "${SB}/make.log")" == "core infra admin " ]]; then ok "make stops at the failing stack"; else no "make stops at the failing stack (got '$(tr '\n' ' ' < "${SB}/make.log")')"; fi

printf '\n== the ./cms shim routes db use to the binary without a script ==\n'
# The shim (`cms`) cd's to its own directory and resolves cms-db from `backend/target/debug`, so a
# copy at the tree root plus a link to the build is the real shim. The binary's `./cms config sync`
# spawns from the tree root, where `cms` would route to the real cms-config; a wrapper `cms` (the
# stub for `config sync`, the real shim for everything else) keeps the row inside the sandbox.
new_sandbox
write_config default
mkdir -p "${SB}/backend/target"
ln -s "${REPO_ROOT}/backend/target/debug" "${SB}/backend/target/debug"
cp "${REPO_ROOT}/cms" "${SB}/cms.real"
cat > "${SB}/cms" <<STUB
#!/usr/bin/env bash
if [[ "\${1:-} \${2:-}" == "config sync" ]]; then
  printf '%s\n' "config sync" >> "\${STUB_SYNC_LOG:-/dev/null}"
  exit 0
fi
exec bash "${SB}/cms.real" "\$@"
STUB
chmod +x "${SB}/cms" "${SB}/cms.real"
OUT="$( cd "${SB}" && PATH="${SB}/bin:${PATH}" \
  STUB_SYNC_LOG="${SB}/sync.log" STUB_MAKE_LOG="${SB}/make.log" \
  bash "${SB}/cms.real" db use evaluate 2>&1 )"
RC=$?
if [[ "$RC" -eq 0 ]]; then ok "./cms db use exits 0 through the shim"; else no "./cms db use exits 0 through the shim (got ${RC}; ${OUT})"; fi
has "and the shim reached the binary switch" 'ACTIVE_DATABASE set to "evaluate" in config.toml'
if [[ -e "${SB}/scripts/__db_use.sh" ]]; then no "the tree carries no scripts/__db_use.sh"; else ok "the tree carries no scripts/__db_use.sh"; fi

if [[ -e "${REPO_ROOT}/scripts/__db_use.sh" ]]; then no "the repo no longer carries scripts/__db_use.sh"; else ok "the repo no longer carries scripts/__db_use.sh"; fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
