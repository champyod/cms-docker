#!/bin/bash
# Guard: `status` reports host privilege from the running containers, not the file.
#
# WS-31 is closed by removing `privileged` from three services, but a host that
# started those containers before the fix still carries the flag, and no amount
# of reading docker-compose.yml can see that. This suite drives `scripts/__status.sh`
# against a stubbed docker so the row is proven to distinguish three states —
# none privileged, the one declared exception, and a regression — and to report
# UNKNOWN rather than PASS when it cannot see the containers at all.
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATUS="${REPO_ROOT}/backend/target/debug/cms-status"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0; fail=0
ok() { pass=$((pass+1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }

# Stub docker: `ps -q` lists ids, `ps --format` feeds the compose label lookup,
# `inspect` prints the three fields the row reads. Every fixture is a file, so a
# test case is the whole environment and nothing leaks between cases.
mkdir -p "$TMP/bin"
cat > "$TMP/bin/docker" <<'STUB'
#!/bin/bash
case "${1:-}" in
  ps)
    if [ "${DOCKER_FAIL:-0}" = "1" ]; then echo "Cannot connect to the Docker daemon" >&2; exit 1; fi
    if printf '%s' "$*" | grep -q -- ' -q'; then
      [ -s "${FIX_IDS}" ] && cat "${FIX_IDS}"
      exit 0
    fi
    if printf '%s' "$*" | grep -q 'table'; then
      echo "NAME  IMAGE  STATUS  PORTS"
      exit 0
    fi
    cat "${FIX_LABELS}"
    exit 0
    ;;
  inspect)
    cat "${FIX_INSPECT}"
    exit 0
    ;;
esac
exit 0
STUB
chmod +x "$TMP/bin/docker"

# run_case <name> <expected substring> <expect_pass|expect_fail>
run_case() {
  local name="$1" want="$2" mode="$3" out
  if [[ ! -x "$STATUS" ]]; then ( cd "$REPO_ROOT/backend" && cargo build -q -p cms-cli --bin cms-status ) || return 1; fi
  out=$(PATH="$TMP/bin:$PATH" CMS_REPO_ROOT="$REPO_ROOT" "$STATUS" 2>&1 | grep 'host privilege' || true)
  case "$mode" in
    has) if printf '%s' "$out" | grep -qF -- "$want"; then ok "$name"; else bad "$name"; printf '     got: %s\n' "$out"; fi ;;
    lacks) if printf '%s' "$out" | grep -qF -- "$want"; then bad "$name"; printf '     got: %s\n' "$out"; else ok "$name"; fi ;;
  esac
}

# fixture name:service:privileged, ... — the flag is stated by the case rather
# than derived from the service name, so a case cannot silently set up the state
# it claims to test.
fixture() { # name:service:privileged triples, comma separated
  local spec="$1"
  : > "$TMP/ids"; : > "$TMP/labels"; : > "$TMP/inspect"
  local entry name rest svc flag
  for entry in $(printf '%s' "$spec" | tr ',' ' '); do
    name="${entry%%:*}"
    rest="${entry#*:}"
    svc="${rest%%:*}"
    flag="${rest##*:}"
    echo "$name" >> "$TMP/ids"
    printf '%s\t%s\n' "$name" "$svc" >> "$TMP/labels"
    printf '/%s|%s|%s\n' "$name" "$flag" "$svc" >> "$TMP/inspect"
  done
  export FIX_IDS="$TMP/ids" FIX_LABELS="$TMP/labels" FIX_INSPECT="$TMP/inspect"
}

# 1. nothing privileged at all
fixture "cms-database:database:false,cms-log-service:log-service:false,cms-nginx-proxy:nginx-proxy:false"
run_case "no privileged container reports PASS" "PASS none privileged" has

# 2. the declared exception is reported as an exception, not as a pass-by-default
fixture "cms-database:database:false,cms-worker-0:worker:true"
run_case "the worker exception is named, not hidden" "PASS only the declared exception (worker: cms-worker-0)" has

# 3. a regression outside the exception is a WARN that names the container
fixture "cms-database:database:false,cms-contest-web-server-1:contest-web-server:true"
run_case "a privileged non-exception is a WARN" "WARN privileged outside the declared exception" has
run_case "the WARN names the offending container" "cms-contest-web-server-1" has

# 4. a regression alongside the exception still warns
fixture "cms-worker-0:worker:true,cms-resource-service-0:resource-service:true"
run_case "exception plus regression still warns" "WARN privileged outside the declared exception" has

# 5. unreadable docker must never become PASS
DOCKER_FAIL=1; export DOCKER_FAIL
run_case "docker ps failure reports UNKNOWN" "UNKNOWN" has
run_case "docker ps failure never reports PASS" "PASS" lacks

# 6. nothing running is UNKNOWN, not a clean bill of health
: > "$TMP/ids"; : > "$TMP/labels"; : > "$TMP/inspect"
export FIX_IDS="$TMP/ids" FIX_LABELS="$TMP/labels" FIX_INSPECT="$TMP/inspect"
DOCKER_FAIL=0; export DOCKER_FAIL
run_case "no containers reports UNKNOWN" "UNKNOWN" has
run_case "no containers never reports PASS" "PASS" lacks

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
