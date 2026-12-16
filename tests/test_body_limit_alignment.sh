#!/usr/bin/env bash
# tests/test_body_limit_alignment.sh — one rendered value caps both the proxy and the panel.
#
# The defect (F-501): the edge enforced a body cap of its own, somewhere between 12 MB and 120 MB,
# while the panel refused bulk uploads at its own 50 MB limit. An upload between the two died as
# nginx's bare 413 with nothing from the panel explaining it, and the value the checkout carried
# was not the value the running vhost enforced (evidence/F-501-body-size-drift/).
#
# Asserted against rendered artifacts: .env as the config sync writes it, the nginx template
# rendered through the renderer's own allowlist, and the panel module imported directly. The two
# numbers are compared, and the refusal is shown to come from the layer the panel documents, so a
# cap that reads right but renders differently fails here.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# The sync is the Rust binary now; the harness resolves and builds it once.
# shellcheck source=/dev/null
source "${REPO_ROOT}/tests/__lib/config_sync_harness.sh"
PREFLIGHT="${REPO_ROOT}/scripts/__preflight.sh"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"
DOMAIN_SH="${REPO_ROOT}/scripts/__domain.sh"
PANEL_LIMITS="${REPO_ROOT}/admin-panel/src/lib/testcase-limits.ts"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/body-limit.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

PANEL_CAP=52428800
PANEL_OVERHEAD=1048576
# The floor the shipped panel cap needs: one byte past the last Content-Length the panel accepts,
# rounded up to the next whole MiB.
EXPECTED_FLOOR_BYTES=$(( PANEL_CAP + PANEL_OVERHEAD + 1 ))
EXPECTED_FLOOR_MIB=$(( (EXPECTED_FLOOR_BYTES + 1048575) / 1048576 ))
ALLOWLIST="$(grep -oE "envsubst '[^']*'" "${DOMAIN_SH}" | head -1 | sed -e "s/^envsubst '//" -e "s/'$//")"

# A deployment tree the real config sync can render, with only the keys this leaf reads set.
make_tree() { # <dir> <panel cap line> <infra section body>
  local dir="$1" panel_line="$2" infra="$3"
  rm -rf "${dir}"
  mkdir -p "${dir}/config" "${dir}/admin-panel/src/lib" "${dir}/scripts"
  # The Rust sync derives the proxy body cap from the panel's own upload-limit module.
  cp "${PANEL_LIMITS}" "${dir}/admin-panel/src/lib/"
  cp "${REPO_ROOT}/config.toml.example" "${dir}/config.toml.example"
  cp "${REPO_ROOT}/config/cms.sample.toml" "${dir}/config/" 2>/dev/null || true
  cp "${REPO_ROOT}/cms" "${dir}/cms" 2>/dev/null || true
  {
    printf '[core]\n'
    printf 'COMPOSE_PROJECT_NAME = "test-project"\n'
    printf 'ACTIVE_DATABASE = "default"\n'
    printf 'POSTGRES_HOST = "database"\n'
    printf 'POSTGRES_PORT = 5432\n'
    printf 'POSTGRES_DB = "testdb"\n'
    printf 'POSTGRES_USER = "testuser"\n'
    printf 'POSTGRES_PASSWORD = "realsecret123456"\n'
    printf 'POSTGRES_BACKUP_PASSWORD = "backupsecret123456"\n'
    printf 'POSTGRES_HOST_AUTH_METHOD = "md5"\n'
    printf '\n[admin]\n'
    [[ -z "${panel_line}" ]] || printf '%s\n' "${panel_line}"
    [[ -z "${infra}" ]] || printf '\n[infra]\n%s\n' "${infra}"
  } > "${dir}/config.toml"
}

run_sync() { # <dir>
  run_config_sync "$1" > "$1/sync.log" 2>&1
}

env_value() { # <dir> <key>
  sed -n "s/^$2=//p" "$1/.env" 2>/dev/null | tail -1 | sed -e 's/^"//' -e 's/"$//'
}

printf '\n== the derivation itself: the floor comes from the panel cap ==\n'
# The derivation is driven through the real sync, in a tree whose config.toml carries the
# operator's pair directly. WHY a tree per case: the derivation is a refusal or a floor that has to
# be shown on a run, and the sync is the Rust binary now.
derive_run() { # <panel cap> <configured proxy cap or empty>
  local dir="${WORK}/derive-$RANDOM-$RANDOM"
  mkdir -p "${dir}/config" "${dir}/admin-panel/src/lib" "${dir}/scripts"
  cp "${REPO_ROOT}/config.toml.example" "${dir}/config.toml.example"
  cp "${REPO_ROOT}/config/"*.sample.toml "${dir}/config/" 2>/dev/null || true
  cp "${PANEL_LIMITS}" "${dir}/admin-panel/src/lib/"
  {
    printf '[core]\n'
    printf 'COMPOSE_PROJECT_NAME = "test-project"\n'
    printf 'ACTIVE_DATABASE = "default"\n'
    printf 'POSTGRES_HOST = "database"\n'
    printf 'POSTGRES_PORT = 5432\n'
    printf 'POSTGRES_DB = "testdb"\n'
    printf 'POSTGRES_USER = "testuser"\n'
    printf 'POSTGRES_PASSWORD = "realsecret123456"\n'
    printf 'POSTGRES_BACKUP_PASSWORD = "backupsecret123456"\n'
    printf 'POSTGRES_HOST_AUTH_METHOD = "md5"\n'
    printf '\n[admin]\n'
    printf 'MAX_TESTCASE_UPLOAD_BYTES = %s\n' "$1"
    printf '\n[infra]\n'
    printf 'PROXY_MAX_BODY_SIZE = "%s"\n' "$2"
  } > "${dir}/config.toml"
  ( PATH="${dir}/bin:${PATH}" run_config_sync "${dir}" ) > "${dir}/sync.log" 2>&1
  local rc=$?
  printf 'RC:%s\n' "${rc}"
  printf 'VALUE:%s\n' "$(sed -n 's/^PROXY_MAX_BODY_SIZE=//p' "${dir}/.env" 2>/dev/null | tail -1)"
  tail -1 "${dir}/sync.log"
}
OUT="$(derive_run "${PANEL_CAP}" "")"; RC=$?
if grep -qF 'RC:0' <<<"${OUT}" && grep -qF "VALUE:${EXPECTED_FLOOR_MIB}M" <<<"${OUT}"; then
  ok "an empty proxy cap renders the derived floor (${EXPECTED_FLOOR_MIB}M)"
else
  no "an empty proxy cap renders the derived floor (want ${EXPECTED_FLOOR_MIB}M, got: $(printf '%s' "${OUT}" | tr '\n' ' '))"
fi
OUT="$(derive_run "${PANEL_CAP}" 100M)"; RC=$?
if grep -qF 'RC:0' <<<"${OUT}" && grep -qF "VALUE:100M" <<<"${OUT}"; then
  ok "a proxy cap above the floor is rendered as set"
else
  no "a proxy cap above the floor is rendered as set (got: $(printf '%s' "${OUT}" | tr '\n' ' '))"
fi
OUT="$(derive_run "${PANEL_CAP}" 10M)"; RC=$?
if grep -qF 'RC:1' <<<"${OUT}" && grep -qF "below ${EXPECTED_FLOOR_MIB}M" <<<"${OUT}"; then
  ok "a proxy cap below the floor is refused with the floor named"
else
  no "a proxy cap below the floor is refused with the floor named (got: $(printf '%s' "${OUT}" | tr '\n' ' '))"
fi
OUT="$(derive_run 104857600 100M)"; RC=$?
if grep -qF 'RC:1' <<<"${OUT}" && grep -qF "below 102M" <<<"${OUT}"; then
  ok "raising the panel cap raises the floor a 100M proxy cap no longer meets"
else
  no "raising the panel cap raises the floor (got: $(printf '%s' "${OUT}" | tr '\n' ' '))"
fi
OUT="$(derive_run 2097152 10M)"; RC=$?
if grep -qF 'RC:0' <<<"${OUT}" && grep -qF "VALUE:10M" <<<"${OUT}"; then
  ok "a small panel cap needs a small floor, so 10M is enough"
else
  no "a small panel cap needs a small floor (got: $(printf '%s' "${OUT}" | tr '\n' ' '))"
fi

printf '\n== the sync renders one value, and the panel keeps its own cap ==\n'
TREE="${WORK}/derived"
make_tree "${TREE}" "MAX_TESTCASE_UPLOAD_BYTES = ${PANEL_CAP}" 'PROXY_MAX_BODY_SIZE = "100M"'
if run_sync "${TREE}"; then ok "the shipped pair renders"; else
  no "the shipped pair renders ($(grep -iE 'error|die' "${TREE}/sync.log" | head -1))"
fi
RENDERED_CAP="$(env_value "${TREE}" PROXY_MAX_BODY_SIZE)"
if [[ "${RENDERED_CAP}" == "100M" ]]; then
  ok ".env carries one proxy cap (${RENDERED_CAP})"
else
  no ".env carries one proxy cap (got '${RENDERED_CAP:-none}')"
fi
if [[ "$(env_value "${TREE}" MAX_TESTCASE_UPLOAD_BYTES)" == "${PANEL_CAP}" ]]; then
  ok "the panel keeps reading its own cap"
else
  no "the panel keeps reading its own cap"
fi

printf '\n== that one value reaches every vhost ==\n'
PROXY_MAX_BODY_SIZE="${RENDERED_CAP}" envsubst "${ALLOWLIST}" < "${TEMPLATE}" > "${WORK}/grader.conf" 2>/dev/null
DIRECTIVES="$(grep -oE 'client_max_body_size [^;]+;' "${WORK}/grader.conf" | sort -u)"
DIRECTIVE_COUNT="$(grep -cF 'client_max_body_size' "${WORK}/grader.conf" || true)"
if [[ "${DIRECTIVE_COUNT}" -eq 4 ]]; then
  ok "the template renders four body-size directives from that value"
else
  no "the template renders four body-size directives from that value (found ${DIRECTIVE_COUNT})"
fi
if [[ "${DIRECTIVES}" == "client_max_body_size ${RENDERED_CAP};" ]]; then
  ok "every vhost renders the same value (${RENDERED_CAP})"
else
  no "every vhost renders the same value (got: $(printf '%s' "${DIRECTIVES}" | tr '\n' ' '))"
fi

printf '\n== a proxy cap below the panel cap stops the sync ==\n'
TREE_LOW="${WORK}/low"
make_tree "${TREE_LOW}" "MAX_TESTCASE_UPLOAD_BYTES = ${PANEL_CAP}" 'PROXY_MAX_BODY_SIZE = "10M"'
if run_sync "${TREE_LOW}"; then
  no "a 10M proxy cap is refused instead of rendering the bare-413 state"
else
  ok "a 10M proxy cap is refused instead of rendering the bare-413 state"
fi
if grep -qF "below ${EXPECTED_FLOOR_MIB}M" "${TREE_LOW}/sync.log"; then
  ok "the refusal names the floor it is below"
else
  no "the refusal names the floor it is below ($(grep -iE 'PROXY_MAX_BODY_SIZE' "${TREE_LOW}/sync.log" | head -1))"
fi
if grep -qx "PROXY_MAX_BODY_SIZE=10M" "${TREE_LOW}/.env" 2>/dev/null; then
  no "no .env is written with the refused value"
else
  ok "no .env is written with the refused value"
fi

printf '\n== raising the panel cap raises the floor ==\n'
TREE_HIGH="${WORK}/high"
make_tree "${TREE_HIGH}" "MAX_TESTCASE_UPLOAD_BYTES = 104857600" 'PROXY_MAX_BODY_SIZE = "100M"'
if run_sync "${TREE_HIGH}"; then
  no "a proxy cap equal to a raised panel cap is refused"
else
  ok "a proxy cap equal to a raised panel cap is refused"
fi
TREE_RAISED="${WORK}/raised"
make_tree "${TREE_RAISED}" "MAX_TESTCASE_UPLOAD_BYTES = 104857600" 'PROXY_MAX_BODY_SIZE = "150M"'
if run_sync "${TREE_RAISED}" && [[ "$(env_value "${TREE_RAISED}" PROXY_MAX_BODY_SIZE)" == "150M" ]]; then
  ok "a proxy cap above the floor is honoured"
else
  no "a proxy cap above the floor is honoured"
fi

printf '\n== an unparseable configured value is refused ==\n'
TREE_BAD="${WORK}/bad"
make_tree "${TREE_BAD}" "MAX_TESTCASE_UPLOAD_BYTES = ${PANEL_CAP}" 'PROXY_MAX_BODY_SIZE = "lots"'
if run_sync "${TREE_BAD}"; then
  no "a value nginx would reject is refused before it reaches nginx"
else
  ok "a value nginx would reject is refused before it reaches nginx"
fi

printf '\n== the preflight row reads the rendered value ==\n'
# The comparison logic is lifted out of the real script and driven directly, because preflight
# runs its whole suite at source time. The same lift the existing body-size suite uses.
awk '
  /^(nginx_size_to_bytes|check_proxy_body_size)\(\) \{/ { grab = 1 }
  grab { print }
  grab && /^}$/ { grab = 0; print "" }
' "${PREFLIGHT}" > "${WORK}/preflight-fns.sh"
{
  printf 'WARN_COUNT=0\n'
  printf 'record_result() { printf "%%s | %%s | %%s\\n" "$1" "$2" "$3"; [[ "$2" == "WARN" ]] && WARN_COUNT=$((WARN_COUNT+1)); return 0; }\n'
  cat "${WORK}/preflight-fns.sh"
} > "${WORK}/preflight-fns.tmp" && mv "${WORK}/preflight-fns.tmp" "${WORK}/preflight-fns.sh"

PROBE_ROOT="${WORK}/probe"
mkdir -p "${PROBE_ROOT}/config" "${PROBE_ROOT}/admin-panel/src/lib"
cp "${PANEL_LIMITS}" "${PROBE_ROOT}/admin-panel/src/lib/testcase-limits.ts"

drive_preflight() { # <proxy env value> <artifact body or empty>
  local proxy="$1" artifact="$2" out
  if [[ -n "${artifact}" ]]; then
    printf '%s\n' "${artifact}" > "${PROBE_ROOT}/config/grader.nginx.conf"
  else
    rm -f "${PROBE_ROOT}/config/grader.nginx.conf"
  fi
  out="$(
    . "${WORK}/preflight-fns.sh"
    REPO_ROOT="${PROBE_ROOT}"
    PROXY_MAX_BODY_SIZE="${proxy}"
    check_proxy_body_size
  )" 2>&1
  printf '%s' "${out}"
}

vhost_artifact() { # <size>
  local size="$1" i
  for i in 1 2 3 4; do printf '    client_max_body_size %s;\n' "${size}"; done
}

OUT="$(drive_preflight "${EXPECTED_FLOOR_MIB}M" "$(vhost_artifact "${EXPECTED_FLOOR_MIB}M")")"
if grep -q 'proxy body size | PASS' <<<"${OUT}" && grep -qF 'config/grader.nginx.conf' <<<"${OUT}"; then
  ok "a rendered config that agrees with the panel cap passes and names the artifact"
else
  no "a rendered config that agrees with the panel cap passes and names the artifact (got: ${OUT})"
fi
if grep -qF "${EXPECTED_FLOOR_MIB}M" <<<"${OUT}"; then
  ok "the row reports the value it read from the artifact"
else
  no "the row reports the value it read from the artifact (got: ${OUT})"
fi
OUT="$(drive_preflight '10M' "$(vhost_artifact "${EXPECTED_FLOOR_MIB}M")")"
if grep -q 'proxy body size | WARN' <<<"${OUT}" && grep -qF 'differs from PROXY_MAX_BODY_SIZE=10M' <<<"${OUT}"; then
  ok "a stale render is reported with both numbers"
else
  no "a stale render is reported with both numbers (got: ${OUT})"
fi
OUT="$(drive_preflight "${EXPECTED_FLOOR_MIB}M" "$(vhost_artifact 52M; vhost_artifact 100M)")"
if grep -q 'proxy body size | WARN' <<<"${OUT}" && grep -qF 'disagree' <<<"${OUT}"; then
  ok "vhosts that disagree on the cap are reported"
else
  no "vhosts that disagree on the cap are reported (got: ${OUT})"
fi
OUT="$(drive_preflight '10M' "$(vhost_artifact 10M)")"
if grep -q 'proxy body size | WARN' <<<"${OUT}" && grep -qF 'bare nginx 413' <<<"${OUT}"; then
  ok "a rendered cap below the panel cap still warns, as for the bare-413 state"
else
  no "a rendered cap below the panel cap still warns (got: ${OUT})"
fi
OUT="$(drive_preflight '100M' '')"
if grep -q 'proxy body size | PASS' <<<"${OUT}" && grep -qF '100M' <<<"${OUT}"; then
  ok "with no artifact the row falls back to the configured value"
else
  no "with no artifact the row falls back to the configured value (got: ${OUT})"
fi

printf '\n== the refusal comes from the panel, not from a gate in front of it ==\n'
if command -v bun >/dev/null 2>&1; then
  BOUNDARY="$(
    PANEL_LIMITS_PATH="${PANEL_LIMITS}" CAP="${PANEL_CAP}" bun -e '
      process.env.MAX_TESTCASE_UPLOAD_BYTES = process.env.CAP;
      const mod = await import(process.env.PANEL_LIMITS_PATH);
      const boundary = mod.MAX_TESTCASE_UPLOAD_BYTES + mod.MULTIPART_OVERHEAD_BYTES;
      console.log(boundary);
      console.log(mod.isRequestBodyTooLarge(String(boundary)) ? "true" : "false");
      console.log(mod.isRequestBodyTooLarge(String(boundary + 1)) ? "true" : "false");
    ' 2>/dev/null
  )"
  ACCEPT_BOUNDARY="$(sed -n 1p <<<"${BOUNDARY}")"
  AT_BOUNDARY="$(sed -n 2p <<<"${BOUNDARY}")"
  OVER_BOUNDARY="$(sed -n 3p <<<"${BOUNDARY}")"
  if [[ "${AT_BOUNDARY}" == "false" && "${OVER_BOUNDARY}" == "true" ]]; then
    ok "the panel accepts ${ACCEPT_BOUNDARY} bytes and refuses one byte more"
  else
    no "the panel accepts its boundary and refuses one byte more (got: ${AT_BOUNDARY}/${OVER_BOUNDARY})"
  fi
  PROXY_BYTES="$(( EXPECTED_FLOOR_MIB * 1048576 ))"
  if (( PROXY_BYTES > ACCEPT_BOUNDARY + 1 )); then
    ok "the rendered proxy cap (${PROXY_BYTES}) is above the last byte the panel refuses (${ACCEPT_BOUNDARY})"
  else
    no "the rendered proxy cap (${PROXY_BYTES}) is above the last byte the panel refuses (${ACCEPT_BOUNDARY})"
  fi
else
  no "bun is available, so the panel boundary is measured rather than assumed"
fi
if grep -qF 'status: 413' "${REPO_ROOT}/admin-panel/src/app/api/testcases/route.ts" \
  && grep -qF 'MAX_TESTCASE_UPLOAD_BYTES' "${REPO_ROOT}/admin-panel/src/app/api/testcases/route.ts"; then
  ok "the documented layer is the panel's own 413, which names the cap"
else
  no "the documented layer is the panel's own 413, which names the cap"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
