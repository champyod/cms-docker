#!/usr/bin/env bash
# tests/test_admin_panel_deploy.sh — the admin deploy entry, and the rule that a serving colour
# is swapped rather than recreated.
#
# WHY a sandbox with stubs: the entry drives docker compose, the colour table, the swap and the
# front reload. Each is a stub here, so the suite proves the decision — swap when a colour serves,
# start colour a when none does — and that the serving colour never appears in an `up` call, without
# a daemon, an image or nginx.
#
# WHY the recreation half matters most: `make admin` used to `compose up` the panel while the front
# kept dialling the recorded colour, so a new build sat healthy on a colour nothing reached. That is
# how the panel served a stale build on 2026-11-26 and Add Admin failed with Postgres 42501.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DEPLOY="${REPO_ROOT}/scripts/__admin_panel_deploy.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SANDBOXES=()
cleanup() { rm -rf "${SANDBOXES[@]+"${SANDBOXES[@]}"}"; }
trap cleanup EXIT

new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/scripts/__lib" "${SB}/config" "${SB}/bin" "${SB}/state" "${SB}/log"
  cp "${DEPLOY}" "${SB}/scripts/"
  cp "${REPO_ROOT}/scripts/__admin_panel_target.sh" "${SB}/scripts/"
  cp "${REPO_ROOT}/scripts/__lib/common.sh" "${SB}/scripts/__lib/"
  : > "${SB}/log/docker"
  : > "${SB}/log/swap"
  : > "${SB}/log/reload"

  cat > "${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_LOG:?}"
if [ "${1:-}" = "inspect" ]; then
  name="${@: -1}"
  if [ -r "${STUB_STATE}/${name}" ]; then cat "${STUB_STATE}/${name}"; else printf 'false\n'; fi
  exit 0
fi
case "$*" in
  *"config --services"*)
    printf '%s\n' database admin-panel-next admin-panel-next-b admin-web-server ranking-web-server
    ;;
esac
exit 0
STUB
  chmod +x "${SB}/bin/docker"

  cat > "${SB}/scripts/__admin_panel_swap.sh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_SWAP_LOG:?}"
exit "${STUB_SWAP_RC:-0}"
STUB
  chmod +x "${SB}/scripts/__admin_panel_swap.sh"

  cat > "${SB}/scripts/__domain_proxy_reload.sh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${STUB_RELOAD_LOG:?}"
exit "${STUB_RELOAD_RC:-0}"
STUB
  chmod +x "${SB}/scripts/__domain_proxy_reload.sh"

  printf 'ADMIN_DOMAIN=admin.example.org\nDOMAIN_NGINX_HTTPS_PORT=443\n' > "${SB}/.env"
  printf '%s' "${SB}"
}

set_running() { # <sandbox> <container> <true|false>
  printf '%s\n' "$3" > "$1/state/$2"
}

run_in() { # <sandbox> [args...]
  local dir="$1"
  shift
  ( cd "$dir" && PATH="${dir}/bin:${PATH}" \
      STUB_LOG="${dir}/log/docker" STUB_STATE="${dir}/state" \
      STUB_SWAP_LOG="${dir}/log/swap" STUB_RELOAD_LOG="${dir}/log/reload" \
      bash scripts/__admin_panel_deploy.sh "$@" ) 2>&1
}

up_calls() { grep -F ' up -d ' "$1/log/docker" || true; }

echo "a running colour is swapped, never recreated"
dir="$(new_sandbox)"
set_running "$dir" cms-admin-panel-next true
out="$(run_in "$dir" --mode img)"; rc=$?
if [[ $rc -eq 0 ]]; then ok "the deploy exits 0"; else no "the deploy exits 0 (rc=$rc: $out)"; fi
if grep -qF -- '--timeout 180' "$dir/log/swap"; then
  ok "the swap is asked to run with the health budget"
else
  no "the swap is asked to run with the health budget (got: $(cat "$dir/log/swap"))"
fi
if grep -qE 'up -d .*(admin-panel-next|admin-panel-next-b)' <<<"$(up_calls "$dir")"; then
  no "no up call names a panel colour (got: $(up_calls "$dir"))"
else
  ok "no up call names a panel colour"
fi
if grep -qF 'admin-web-server' <<<"$(up_calls "$dir")"; then
  ok "the rest of the admin profile is still deployed"
else
  no "the rest of the admin profile is still deployed (got: $(up_calls "$dir"))"
fi
if grep -qF 'pull' "$dir/log/docker"; then ok "images are pulled before any start"; else no "images are pulled before any start"; fi

echo "no colour running starts colour a and records it"
dir="$(new_sandbox)"
out="$(run_in "$dir" --mode img)"; rc=$?
if [[ $rc -eq 0 ]]; then ok "the deploy exits 0"; else no "the deploy exits 0 (rc=$rc: $out)"; fi
if grep -qF -- 'admin-panel-next' <<<"$(up_calls "$dir")" && grep -qF -- '--wait' <<<"$(up_calls "$dir")"; then
  ok "colour a is started and waited for"
else
  no "colour a is started and waited for (got: $(up_calls "$dir"))"
fi
if [[ "$(cat "$dir/config/admin-panel-colour" 2>/dev/null)" == "a" ]]; then
  ok "the recorded colour becomes a"
else
  no "the recorded colour becomes a (got: $(cat "$dir/config/admin-panel-colour" 2>/dev/null))"
fi
if [[ ! -s "$dir/log/swap" ]]; then ok "the swap is not run for a first start"; else no "the swap is not run for a first start"; fi
if grep -qF -- '--strict' "$dir/log/reload"; then ok "the front is re-pointed at colour a"; else no "the front is re-pointed at colour a"; fi

echo "src mode builds instead of pulling"
dir="$(new_sandbox)"
set_running "$dir" cms-admin-panel-next true
out="$(run_in "$dir" --mode src)"; rc=$?
if [[ $rc -eq 0 ]]; then ok "the deploy exits 0"; else no "the deploy exits 0 (rc=$rc: $out)"; fi
if grep -qF -- '--build' <<<"$(up_calls "$dir")"; then
  ok "the other services are built"
else
  no "the other services are built (got: $(up_calls "$dir"))"
fi

echo "a failed swap fails the deploy"
dir="$(new_sandbox)"
set_running "$dir" cms-admin-panel-next true
out="$(STUB_SWAP_RC=1 run_in "$dir" --mode img)"; rc=$?
if [[ $rc -ne 0 ]]; then ok "a failed swap exits non-zero"; else no "a failed swap exits non-zero (got $rc)"; fi

echo "a front that cannot be re-pointed refuses to claim success"
dir="$(new_sandbox)"
out="$(STUB_RELOAD_RC=1 run_in "$dir" --mode img)"; rc=$?
if [[ $rc -ne 0 ]]; then ok "a failed reload exits non-zero"; else no "a failed reload exits non-zero (got $rc)"; fi
if grep -qF 'could not be pointed at it' <<<"$out"; then
  ok "the refusal names the reload it needs"
else
  no "the refusal names the reload it needs (got: $out)"
fi

echo "an unknown mode or argument is refused"
dir="$(new_sandbox)"
out="$(run_in "$dir" --mode docker)"; rc=$?
if [[ $rc -ne 0 ]]; then ok "an unknown mode exits non-zero"; else no "an unknown mode exits non-zero"; fi
if grep -qF 'must be img or src' <<<"$out"; then ok "the refusal names the accepted modes"; else no "the refusal names the accepted modes"; fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
(( fail == 0 ))
