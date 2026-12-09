#!/usr/bin/env bash
# tests/test_host_redirect.sh — the port-80 redirect target comes from configuration, not Host.
#
# WHY (F-S01-01, CWE-601): the :80 vhost answered 'return 301 https://$host$request_uri', so a
# request carrying 'Host: evil.example' was answered with a Location for evil.example — an open
# redirect whose target the caller chose. The redirect must be built from the configured name
# set the renderer already holds: every configured name (primary, admin, ranking, OJ) to its own
# https name, and every other Host to the primary domain. One rule for every name.
#
# The test drives the real renderer (scripts/__domain.sh setup --apply --cert selfsigned) inside the
# shared domain sandbox and reads the rendered file, then evaluates the map the way nginx does. No
# network, no container and no certificate.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DOMAIN="${REPO_ROOT}/scripts/__domain.sh"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"

# shellcheck source=__lib/domain_sandbox.sh
source "${SCRIPT_DIR}/__lib/domain_sandbox.sh"
trap domain_sandbox_cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

sandbox() { # creates a sandbox with the nginx template and no-op certbot/docker
  local dir
  dir="$(domain_sandbox)"
  cp "${TEMPLATE}" "${dir}/config/"
  printf '#!/bin/bash\nexit 0\n' > "${dir}/bin/certbot"
  printf '#!/bin/bash\nexit 0\n' > "${dir}/bin/docker"
  chmod +x "${dir}/bin"/*
  printf '%s' "${dir}"
}

render() { # <dir> then the domain flags the caller wants; renders into <dir>/config/grader.nginx.conf
  local dir="$1"
  shift
  env -i PATH="${dir}/bin:${PATH}" HOME="${HOME}" bash "${dir}/scripts/__domain.sh" setup --apply \
    --cert selfsigned --email ops@example.org "${@}" >/dev/null 2>&1
}

# Evaluates the rendered map the way nginx does: an exact key wins, anything else takes default.
map_lookup() { # <map-block-file> <host>
  awk -v h="$2" '
    /^[[:space:]]+default "/ {
      d = $2; gsub(/"/, "", d); gsub(/;/, "", d)
    }
    /^[[:space:]]+"/ {
      k = $1; gsub(/"/, "", k)
      v = $2; gsub(/"/, "", v); gsub(/;/, "", v)
      if (k == tolower(h)) { print v; found = 1; exit }
    }
    END { if (!found) print d }
  ' "$1"
}

port80_block() { # <conf>: the first vhost, up to the first TLS listener
  sed -n '1,/listen 443/p' "$1"
}

printf '\n== the rendered port-80 redirect is built from configuration ==\n'
dir="$(sandbox)"
if render "$dir" \
    --domain grader.example.org --admin-domain admin.example.org \
    --oj-domain oj.example.org --ranking-domain ranking.example.org; then
  ok "the renderer produced the front config"
else
  no "the renderer produced the front config"
fi
conf="${dir}/config/grader.nginx.conf"
if [[ ! -f "${conf}" ]]; then
  no "the rendered config exists"
  printf '\nPASS: %d  FAIL: %d\n' "${pass}" "${fail}"
  exit 1
fi
ok "the rendered config exists"
port80="$(port80_block "${conf}")"
if grep -qF 'return 301 https://$cms_https_redirect_host$request_uri;' <<<"${port80}"; then
  ok "the :80 redirect answers with the mapped name"
else
  no "the :80 redirect does not answer with the mapped name"
fi
if grep -qF 'https://$host$request_uri' <<<"${port80}"; then
  no "the request's Host is still the redirect target"
else
  ok "the request's Host is not the redirect target"
fi
if grep -qF '${HTTPS_REDIRECT_MAP}' "${conf}"; then
  no "the renderer left the HTTP_REDIRECT_MAP placeholder unsubstituted"
else
  ok "the renderer substituted the redirect map (it is in the envsubst allowlist)"
fi
if grep -qF '${HTTPS_REDIRECT_MAP}' "$DOMAIN" && grep -qF '${HTTPS_REDIRECT_MAP}' "$TEMPLATE"; then
  ok "the renderer owns the redirect map placeholder, and the template asks for it"
else
  no "the renderer or the template does not carry the redirect map placeholder"
fi
if grep -qF 'return 301 https://$host$request_uri' "$TEMPLATE"; then
  no "the template still builds the redirect from the request's Host"
else
  ok "the template never builds the redirect from the request's Host"
fi

printf '\n== the map covers every configured name, one rule each ==\n'
map_block="${dir}/map.txt"
awk '/^map \$host \$cms_https_redirect_host \{/ {f=1} f {print} f && /^\}/ {exit}' "${conf}" > "${map_block}"
if [[ -s "${map_block}" ]]; then
  ok "the rendered config carries the redirect map"
else
  no "the rendered config carries no redirect map"
fi
if grep -qF 'default "grader.example.org";' "${map_block}" 2>/dev/null; then
  ok "a Host outside the configured set falls back to the primary domain"
else
  no "the map has no primary-domain fallback"
fi
keys=0
for name in grader.example.org admin.example.org ranking.example.org oj.example.org; do
  if grep -qF "\"${name}\" \"${name}\";" "${map_block}" 2>/dev/null; then
    ok "the map sends ${name} to its own https name"
    keys=$((keys + 1))
  else
    no "the map does not send ${name} to its own https name"
  fi
done
map_keys="$(grep -cE '^[[:space:]]+"' "${map_block}" 2>/dev/null || true)"
if [[ "${map_keys}" -eq "${keys}" && "${keys}" -eq 4 ]]; then
  ok "the map carries exactly the four configured names (no name-specific extras)"
else
  no "the map carries ${map_keys} entries for ${keys} configured names"
fi
server_names="$(sed -n '/listen 80 default_server/,/^}/p' "${conf}" | sed -nE 's/^[[:space:]]+server_name (.*);/\1/p' | tr ' ' '\n' | sort)"
map_names="$(sed -nE 's/^[[:space:]]+"([^"]+)" "[^"]+";/\1/p' "${map_block}" | sort)"
if [[ -n "${server_names}" ]] && diff -q <(printf '%s\n' "${server_names}") <(printf '%s\n' "${map_names}") >/dev/null 2>&1; then
  ok "the map keys are the same names the :80 vhost answers for"
else
  no "the map keys differ from the :80 server_name set ($(printf '%s' "${map_names}" | tr '\n' ' ') vs $(printf '%s' "${server_names}" | tr '\n' ' '))"
fi

printf '\n== the map answers the way nginx would for real and hostile Hosts ==\n'
for name in grader.example.org admin.example.org ranking.example.org oj.example.org; do
  target="$(map_lookup "${map_block}" "${name}")"
  if [[ "${target}" == "${name}" ]]; then
    ok "Host: ${name} goes to its own configured name"
  else
    no "Host: ${name} resolved to '${target}', not its own name"
  fi
done
for hostile in evil.example EVIL.EXAMPLE attacker.example.org www.grader.example.org; do
  target="$(map_lookup "${map_block}" "${hostile}")"
  if [[ "${target}" == "grader.example.org" ]]; then
    ok "Host: ${hostile} goes to the primary domain (the override never reaches the Location)"
  else
    no "Host: ${hostile} resolved to '${target}'"
  fi
  if grep -qiF -- "${hostile}" <<<"https://${target}/"; then
    no "Host: ${hostile} still appears in its own Location"
  fi
done
if grep -qi 'evil' <<<"https://$(map_lookup "${map_block}" evil.example)/"; then
  no "an attacker-chosen name reached the Location"
else
  ok "no attacker-chosen name reaches the Location"
fi

printf '\n== the map follows the configured set, not a fixed list ==\n'
dir2="$(sandbox)"
if render "$dir2" --domain grader.example.org --admin-domain admin.example.org; then
  ok "a deployment with only primary + admin renders"
else
  no "a deployment with only primary + admin renders"
fi
conf2="${dir2}/config/grader.nginx.conf"
map2="${dir2}/map.txt"
awk '/^map \$host \$cms_https_redirect_host \{/ {f=1} f {print} f && /^\}/ {exit}' "${conf2}" > "${map2}" 2>/dev/null || true
keys2="$(grep -cE '^[[:space:]]+"' "${map2}" 2>/dev/null || true)"
if grep -qF '"admin.example.org" "admin.example.org";' "${map2}" 2>/dev/null &&
   [[ "${keys2}" -eq 2 ]] &&
   ! grep -qF 'ranking.example.org' "${map2}" 2>/dev/null; then
  ok "only the configured names are in the map (2 of 2; the unset ranking/OJ names are absent)"
else
  no "the map does not follow the configured set (${keys2} entries)"
fi
if [[ "$(map_lookup "${map2}" evil.example)" == "grader.example.org" ]]; then
  ok "an unknown Host still falls back to the primary in a partial deployment"
else
  no "an unknown Host did not fall back to the primary in a partial deployment"
fi

printf '\nPASS: %d  FAIL: %d\n' "${pass}" "${fail}"
[[ "${fail}" -eq 0 ]]
