#!/usr/bin/env bash
# A recreated upstream must not leave grader-nginx-proxy serving the old address.
# `scripts/__domain_proxy_reload.sh` is gone; the reload is `./cms domain-proxy-reload` (Rust
# `cms-proxy-reload`), so this suite drives the binary in a throwaway tree with a stub `docker` and
# a stub `scripts/__domain.sh`.
set -uo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${REPO_ROOT}/backend/target/debug/cms-proxy-reload"
TREE="${REPO_ROOT}/tools/cms-tui/src/core/docker.rs"
MAKEFILE="${REPO_ROOT}/Makefile"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

ensure_binary() {
  local stale
  stale="$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$BIN" -print -quit 2>/dev/null)"
  if [[ -x "$BIN" && -z "$stale" ]]; then return 0; fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-proxy-reload ) || exit 1
  [[ -x "$BIN" ]] || { printf 'FAIL: %s was not built\n' "$BIN" >&2; exit 1; }
}

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
DOCKER_LOG="${SANDBOX}/docker.log"
export DOCKER_LOG
mkdir -p "${SANDBOX}/bin" "${SANDBOX}/scripts"
cat > "${SANDBOX}/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  ps) [[ -n "${PROXY_RUNNING:-}" ]] && printf '%s\n' 'grader-nginx-proxy' ;;
  exec) printf '%s\n' "$*" >> "${DOCKER_LOG}"; [[ -n "${EXEC_FAILS:-}" ]] && exit 1 ;;
esac
exit 0
STUB
chmod +x "${SANDBOX}/bin/docker"
cat > "${SANDBOX}/scripts/__domain.sh" <<'STUB'
#!/usr/bin/env bash
# A domain render that fails when `render-fails` exists, so the non-strict path falls back to the
# reload of the config in place (the strict path refuses instead).
[[ -f "$(dirname "$0")/../render-fails" ]] && exit 1
exit 0
STUB
chmod +x "${SANDBOX}/scripts/__domain.sh"
export PATH="${SANDBOX}/bin:${PATH}"
: > "${SANDBOX}/render-fails"

# run_reload [args...] — the binary alone in the sandbox tree.
run_reload() {
  ( cd "$SANDBOX" && env CMS_REPO_ROOT="$SANDBOX" PATH="${SANDBOX}/bin:${PATH}" "$BIN" "$@" ) >/dev/null 2>&1
}

ensure_binary

echo "a deploy without the domain stack is not a failure"
if PROXY_RUNNING="" run_reload; then
  ok "exits 0 when grader-nginx-proxy is not running"
else
  no "exits 0 when grader-nginx-proxy is not running"
fi
if [[ ! -s "$DOCKER_LOG" ]]; then
  ok "no reload attempted without a container"
else
  no "no reload attempted without a container"
fi

echo "a running proxy is reloaded so upstreams are re-resolved"
PROXY_RUNNING=1 run_reload
if grep -q 'exec grader-nginx-proxy nginx -s reload' "$DOCKER_LOG" 2>/dev/null; then
  ok "runs nginx -s reload in grader-nginx-proxy"
else
  no "runs nginx -s reload in grader-nginx-proxy"
fi

echo "a failed reload never fails the deploy that succeeded"
rm -f "$DOCKER_LOG"
if EXEC_FAILS=1 PROXY_RUNNING=1 run_reload; then
  ok "exits 0 when the reload fails"
else
  no "exits 0 when the reload fails"
fi
if grep -q 'exec grader-nginx-proxy nginx -s reload' "$DOCKER_LOG" 2>/dev/null; then
  ok "the failed reload was still attempted"
else
  no "the failed reload was still attempted"
fi

echo "deploy actually runs this reload"
if grep -q 'RELOAD_VERB' "$TREE" && grep -q 'run_verb(RELOAD_VERB' "$TREE" &&
  ! grep -q '__domain_proxy_reload.sh' "$TREE"; then
  ok "DockerClient::deploy delegates to the domain-proxy-reload verb"
else
  no "DockerClient::deploy delegates to the domain-proxy-reload verb"
fi

# A deploy has no terminal to answer __domain.sh's optional-feature prompts; the binary must hand
# the render a null stdin.
if grep -q 'stdin(Stdio::null())' "${REPO_ROOT}/backend/crates/cms-cli/src/proxy_reload.rs"; then
  ok "the domain render is non-interactive"
else
  no "the domain render is non-interactive"
fi

# A compose-file change (a mount) is applied only on recreate; a restart keeps
# the old container and the front stays broken. The refresh is the Rust
# `cms-contest-dns` binary now, so the argv is pinned in its source.
if grep -Fq '"up", "-d", "--no-deps", "--force-recreate", "nginx-proxy"' "${REPO_ROOT}/backend/crates/cms-cli/src/contest_dns_script.rs"; then
  ok "the contest front is recreated, not restarted"
else
  no "the contest front is recreated, not restarted"
fi

# `make -n` rather than grepping the Makefile: a grep would still pass on a
# commented-out line, and it would not follow the DOMAIN_PROXY_RELOAD variable
# to the command it expands to. The dry run asks make itself what it would
# execute, so a line make would never run cannot satisfy this.
if ! command -v make >/dev/null 2>&1; then
  no "make is available to resolve the deploy targets"
else
  ok "make is available to resolve the deploy targets"

  for stack in admin contest; do
    if make -n -C "$REPO_ROOT" "$stack" 2>/dev/null \
      | grep -q 'domain-proxy-reload'; then
      ok "make ${stack} reloads the domain proxy"
    else
      no "make ${stack} reloads the domain proxy"
    fi
  done

  # Teardown removes containers instead of recreating them, so a reload there
  # would fire against a proxy that is on its way down.
  teardown_ok=1
  for target in admin-stop admin-clean contest-stop contest-clean core-stop; do
    if make -n -C "$REPO_ROOT" "$target" 2>/dev/null \
      | grep -q 'domain-proxy-reload'; then
      teardown_ok=0
      echo "        unexpected reload in make ${target}"
    fi
  done
  if [[ "$teardown_ok" -eq 1 ]]; then
    ok "make teardown targets leave the proxy alone"
  else
    no "make teardown targets leave the proxy alone"
  fi
fi

printf '\n== --strict is the swap'"'"'s contract: it fails where the deploy path warns ==\n'
strict() { run_reload --strict; }

if PROXY_RUNNING="" strict; then
  no "--strict fails when there is no front to re-render"
else
  ok "--strict fails when there is no front to re-render"
fi

before_lines="$(wc -l < "$DOCKER_LOG" 2>/dev/null || printf '0')"
: > "${SANDBOX}/render-fails"
if PROXY_RUNNING=1 strict; then
  no "--strict fails when the render is rejected"
else
  ok "--strict fails when the render is rejected"
fi
if [[ "$(wc -l < "$DOCKER_LOG" 2>/dev/null || printf '0')" == "$before_lines" ]]; then
  ok "--strict does not fall back to reloading the config in place"
else
  no "--strict does not fall back to reloading the config in place"
fi
rm -f "${SANDBOX}/render-fails"

if PROXY_RUNNING=1 EXEC_FAILS=1 strict; then
  no "--strict fails when the reload fails"
else
  ok "--strict fails when the reload fails"
fi
if PROXY_RUNNING=1 strict; then
  ok "--strict succeeds on a clean render and reload"
else
  no "--strict succeeds on a clean render and reload"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
