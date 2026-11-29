#!/usr/bin/env bash
# tests/test_admin_prefix_binding.sh — the admin panel answers on its own vhost only.
#
# The defect (F-001, F-007 prefix half): the route table mounted the panel a second time on the
# contest vhost at ADMIN_ROUTE_PATH, so `GET cms.mwit.ac.th/admin/en/auth/login` returned the
# panel's login page (HTTP/2 200, 18840 B, byte-identical to the admin host — recorded live in
# evidence/F-001-admin-prefix-frontdoor/), and `/admin/api/users` answered the panel's 401 there.
# A public site is not an administrative surface.
#
# Asserted against the rendered artifact: the route blocks the renderer produces and the front
# door the template renders from them, so a block that never reaches nginx — or one that reaches
# it under a name nobody expected — fails here even when the table looks right.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
ROUTES="${REPO_ROOT}/scripts/__domain_routes.sh"
HEADER_SCRIPT="${REPO_ROOT}/scripts/__security_headers.sh"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"
DOMAIN_SH="${REPO_ROOT}/scripts/__domain.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/admin-prefix.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

ALLOWLIST="$(grep -oE "envsubst '[^']*'" "${DOMAIN_SH}" | head -1 | sed -e "s/^envsubst '//" -e "s/'$//")"

# The whole front door, from the real route table and the real template. The panel's colour is
# supplied as the lever the renderer reads, which is what a fresh deployment sets.
render() { # <extra env assignments...>
  env -i PATH="$PATH" HOME="${HOME:-/tmp}" LC_ALL=C \
    DOMAIN_NAME=cms.example.org ADMIN_DOMAIN=admin.example.org \
    OJ_DOMAIN=oj.example.org RANKING_DOMAIN=ranking.example.org \
    CERT_LINEAGE_DOMAIN=cms.example.org \
    ACME_HOST_NAMES="cms.example.org admin.example.org oj.example.org ranking.example.org" \
    DOMAIN_ROUTE_RESOLVER=127.0.0.11 ADMIN_PANEL_COLOUR=a \
    ALLOWLIST="${ALLOWLIST}" TEMPLATE="${TEMPLATE}" \
    "$@" \
    bash -c '
      set -uo pipefail
      log_die() { printf "DIE: %s\n" "$*" >&2; exit 9; }
      log_warn() { :; }
      source "$1"
      source "$2"
      _domain_routes_build || exit 3
      _routes_front_vhost_map | sed "s/^/MAP|/"
      printf "PRIMARY_BLOCKS|%s\n" "$PRIMARY_ROUTE_BLOCKS"
      printf "ADMIN_BLOCKS|%s\n" "$ADMIN_ROUTE_BLOCKS"
      printf "ARTIFACT|\n"
      envsubst "$ALLOWLIST" < "$TEMPLATE"
    ' _ "${HEADER_SCRIPT}" "${ROUTES}" 2>&1
}

# One vhost's server block out of the rendered artifact, found by its server_name: everything
# from the enclosing `server {` to the closing brace at column 0.
server_block() { # <artifact> <hostname>
  awk -v want="$2" '
    /^server \{/ { buf = $0 "\n"; inside = 1; next }
    inside { buf = buf $0 "\n"; if ($0 ~ /^}/) { if (buf ~ ("server_name " want ";")) { printf "%s", buf; exit } ; inside = 0; buf = "" } }
  ' <<<"$1"
}

map_line() { grep -F "MAP|$1|" <<<"$2" | head -1; }

printf '\n== the contest vhost no longer serves the panel ==\n'
OUT="$(render)"; RENDER_RC=$?
if [[ "$RENDER_RC" -ne 0 ]]; then
  no "the default render succeeds (rc ${RENDER_RC}: $(printf '%s' "${OUT}" | head -2 | tr '\n' ' '))"
else
  ok "the default render succeeds"
fi
PRIMARY="$(server_block "${OUT}" cms.example.org)"
ADMIN_VHOST="$(server_block "${OUT}" admin.example.org)"
if [[ -z "${PRIMARY}" || -z "${ADMIN_VHOST}" ]]; then
  no "both vhosts are present in the artifact"
else
  ok "both vhosts are present in the artifact"
fi
if grep -qF 'cms_admin' <<<"${PRIMARY}"; then
  no "the contest vhost carries no target for the panel"
else
  ok "the contest vhost carries no target for the panel"
fi
if grep -qE '^[[:space:]]*location [^ ]*admin' <<<"${PRIMARY}"; then
  no "the contest vhost declares no location under the admin prefix"
else
  ok "the contest vhost declares no location under the admin prefix"
fi
if grep -qF 'set $cms_admin' <<<"${ADMIN_VHOST}" && grep -qE '^    location / \{' <<<"${ADMIN_VHOST}"; then
  ok "the panel still answers at the admin vhost root"
else
  no "the panel still answers at the admin vhost root"
fi
if grep -qF 'location /classic/' <<<"${ADMIN_VHOST}"; then
  ok "the classic admin still answers on the admin vhost"
else
  no "the classic admin still answers on the admin vhost"
fi

printf '\n== the recorded live request now falls to the contest route ==\n'
# GET /admin/en/auth/login on the contest vhost: with no admin location, the vhost root is the
# most specific block that matches, and it dials the contest upstream.
URI="/admin/en/auth/login"
shadow=""
while IFS= read -r matcher; do
  [[ -n "${matcher}" ]] || continue
  path="${matcher%/}"
  path="${path#= }"
  [[ "${path}" == /* ]] || continue
  [[ "${path}" == "/" ]] && continue
  [[ "${URI}" == "${path}"* ]] || continue
  shadow="${matcher}"
done < <(grep -oE '^[[:space:]]*location [^ ]+' <<<"${PRIMARY}" | sed -e 's/^[[:space:]]*location //')
if [[ -z "${shadow}" ]]; then
  ok "no location under the admin prefix answers the recorded request"
else
  no "no location under the admin prefix answers the recorded request (matched: ${shadow})"
fi
if grep -qF 'proxy_pass http://$cms_primary;' <<<"${PRIMARY}"; then
  ok "the vhost root answers it from the contest upstream"
else
  no "the vhost root answers it from the contest upstream"
fi

printf '\n== the exposure map stops advertising the prefix ==\n'
PRIMARY_MAP="$(map_line primary "${OUT}")"
PRIMARY_PATHS="$(sed -e 's/^MAP|[^|]*|[^|]*|//' -e 's/|.*$//' <<<"${PRIMARY_MAP}")"
if [[ " ${PRIMARY_PATHS} " == *" /admin "* ]]; then
  no "the contest vhost map lists no /admin path (got: ${PRIMARY_MAP})"
else
  ok "the contest vhost map lists no /admin path (paths: ${PRIMARY_PATHS})"
fi
ADMIN_MAP="$(map_line admin "${OUT}")"
if grep -qF '/=ADMIN_ROUTE_PATH' <<<"${ADMIN_MAP}"; then
  ok "the admin vhost keeps ADMIN_ROUTE_PATH as the key that owns its root"
else
  no "the admin vhost keeps ADMIN_ROUTE_PATH as the key that owns its root (got: ${ADMIN_MAP})"
fi

printf '\n== the mirror is a lever, not a deletion ==\n'
OUT_ON="$(render ADMIN_PRIMARY_ROUTE_ENABLED=1)"; ON_RC=$?
if [[ "$ON_RC" -eq 0 ]] && grep -qF 'location /admin/' <<<"$(server_block "${OUT_ON}" cms.example.org)"; then
  ok "ADMIN_PRIMARY_ROUTE_ENABLED=1 restores the mirror for a deployment that wants it"
else
  no "ADMIN_PRIMARY_ROUTE_ENABLED=1 restores the mirror (rc ${ON_RC})"
fi
if grep -qF 'rewrite ^/admin/(.*)$ /$1 break;' <<<"$(server_block "${OUT_ON}" cms.example.org)"; then
  ok "the restored mirror keeps the prefix-stripping rewrite"
else
  no "the restored mirror keeps the prefix-stripping rewrite"
fi
OUT_ON_PATH="$(render ADMIN_PRIMARY_ROUTE_ENABLED=1 ADMIN_ROUTE_PATH=/panel)"
if grep -qF 'location /panel/' <<<"$(server_block "${OUT_ON_PATH}" cms.example.org)"; then
  ok "the restored mirror honours the operator's path"
else
  no "the restored mirror honours the operator's path"
fi

printf '\n== an unknown lever value stops the render ==\n'
for bad in 2 yes on true; do
  OUT_BAD="$(render "ADMIN_PRIMARY_ROUTE_ENABLED=${bad}")"; BAD_RC=$?
  if [[ "$BAD_RC" -eq 0 ]] || grep -qF 'location /admin/' <<<"$(server_block "${OUT_BAD}" cms.example.org)"; then
    no "ADMIN_PRIMARY_ROUTE_ENABLED=${bad} is refused (rc ${BAD_RC})"
  else
    ok "ADMIN_PRIMARY_ROUTE_ENABLED=${bad} is refused"
  fi
done

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
