#!/usr/bin/env bash
# tests/test_csp_enforcing.sh — the edge sends an enforcing CSP that names a report target.
#
# The defect (F-003, F-103): all three live vhosts sent `content-security-policy-report-only`
# with no `report-uri`, so the policy blocked nothing and collected nothing. Measured on the
# host: `evidence/F-103-csp-not-enforced/` in the penetration-test tree.
#
# Asserted against the rendered artifact, not the renderer's variables: the template is rendered
# through the renderer's own envsubst allowlist, so a directive that never reaches nginx — or a
# header name that arrives wrapped — fails here even when the builder looks right.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
HEADER_SCRIPT="${REPO_ROOT}/scripts/__security_headers.sh"
ROUTES="${REPO_ROOT}/scripts/__domain_routes.sh"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"
DOMAIN_SH="${REPO_ROOT}/scripts/__domain.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/csp-enforcing.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

# The renderer's own allowlist, read where it is declared rather than restated: a name the
# renderer substitutes is the only kind this test may rely on, and a name it does not would reach
# nginx as a literal `${...}` — the site-down failure of an unrendered directive.
ALLOWLIST="$(grep -oE "envsubst '[^']*'" "${DOMAIN_SH}" | head -1 | sed -e "s/^envsubst '//" -e "s/'$//")"

# The whole front door, rendered by the real builder through the real template. Prints the
# artifact on success, and the refusal on stderr with a non-zero status otherwise.
render() { # <extra env assignments...>
  env -i PATH="$PATH" HOME="${HOME:-/tmp}" LC_ALL=C REPO_ROOT="${REPO_ROOT}" \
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
      _security_headers_build || exit 4
      envsubst "$ALLOWLIST" < "$TEMPLATE"
    ' _ "${HEADER_SCRIPT}" "${ROUTES}" 2>&1
}

# Counts of a fixed string in the artifact. Four TLS vhosts declare the header at server level;
# the primary vhost's static-asset location must re-declare it because a location that declares
# any add_header drops every server-level one, so a complete render carries five.
VHOST_COUNT=4
HEADER_SITES=5
count() { grep -cF -- "$1" <<<"$2" || true; }

printf '\n== the default render enforces the policy ==\n'
OUT="$(render)"; RENDER_RC=$?
if [[ "$RENDER_RC" -ne 0 ]]; then
  no "the default render succeeds (rc ${RENDER_RC}: $(printf '%s' "${OUT}" | head -2 | tr '\n' ' '))"
else
  ok "the default render succeeds"
fi
if [[ "$(count 'add_header Content-Security-Policy "' "${OUT}")" -eq "${HEADER_SITES}" ]] \
  && [[ "$(count 'listen 443 ssl;' "${OUT}")" -eq "${VHOST_COUNT}" ]]; then
  ok "every vhost sends the enforcing header name (${VHOST_COUNT} vhosts, ${HEADER_SITES} sites with the static location)"
else
  no "every vhost sends the enforcing header name (found $(count 'add_header Content-Security-Policy "' "${OUT}") headers in $(count 'listen 443 ssl;' "${OUT}") vhosts)"
fi
if grep -qF 'Content-Security-Policy-Report-Only' <<<"${OUT}"; then
  no "the default render is not report-only"
else
  ok "the default render is not report-only"
fi
if [[ "$(count 'report-uri /csp-report' "${OUT}")" -eq "${HEADER_SITES}" ]]; then
  ok "every enforced policy names the first-party report target"
else
  no "every enforced policy names the first-party report target (found $(count 'report-uri /csp-report' "${OUT}"))"
fi
if [[ "$(count 'location = /csp-report {' "${OUT}")" -eq "${VHOST_COUNT}" ]]; then
  ok "every vhost serves the sink the report target names"
else
  no "every vhost serves the sink the report target names (found $(count 'location = /csp-report {' "${OUT}"))"
fi
if [[ "$(count '{' "${OUT}")" -eq "$(count '}' "${OUT}")" ]]; then
  ok "the rendered artifact keeps its block braces balanced"
else
  no "the rendered artifact keeps its block braces balanced"
fi

printf '\n== the policy itself is still the configured one ==\n'
if grep -qF "default-src 'self'; script-src 'self'" <<<"${OUT}"; then
  ok "the rendered policy carries the configured source lists"
else
  no "the rendered policy carries the configured source lists"
fi
OUT_CUSTOM="$(render CSP_SCRIPT_SRC="'self' https://cdn.example.org")"
if grep -qF "script-src 'self' https://cdn.example.org" <<<"${OUT_CUSTOM}"; then
  ok "an operator's source list reaches the rendered header"
else
  no "an operator's source list reaches the rendered header"
fi

printf '\n== the report-only copy is kept for tuning ==\n'
OUT_TUNE="$(render CSP_MODE=enforce+report-only)"
if [[ "$(count 'add_header Content-Security-Policy "' "${OUT_TUNE}")" -eq "${HEADER_SITES}" ]] \
  && [[ "$(count 'add_header Content-Security-Policy-Report-Only "' "${OUT_TUNE}")" -eq "${HEADER_SITES}" ]] \
  && [[ "$(count 'add_header Content-Security-Policy "' "${OUT_TUNE}")" -eq "${HEADER_SITES}" ]]; then
  ok "the tuning state sends the enforcing header and the report copy together"
else
  no "the tuning state sends the enforcing header and the report copy together"
fi
if [[ "$(count 'report-uri /csp-report' "${OUT_TUNE}")" -eq "$(( 2 * HEADER_SITES ))" ]]; then
  ok "the report copy names the same report target as the enforced policy"
else
  no "the report copy names the same report target as the enforced policy (found $(count 'report-uri /csp-report' "${OUT_TUNE}"))"
fi
OUT_REPORT="$(render CSP_MODE=report-only)"
if [[ "$(count 'add_header Content-Security-Policy "' "${OUT_REPORT}")" -eq 0 ]] \
  && [[ "$(count 'add_header Content-Security-Policy-Report-Only "' "${OUT_REPORT}")" -eq "${HEADER_SITES}" ]]; then
  ok "report-only stays available as a first rollout"
else
  no "report-only stays available as a first rollout"
fi
if [[ "$(count 'report-uri /csp-report' "${OUT_REPORT}")" -eq "${HEADER_SITES}" ]]; then
  ok "a report-only rollout still collects"
else
  no "a report-only rollout still collects"
fi

printf '\n== an unknown lever value stops the render instead of choosing for the operator ==\n'
for bad in "CSP_MODE=Enforce" "CSP_MODE=enforced" "CSP_MODE=none" "CSP_ENABLED=2" "CSP_ENABLED=yes"; do
  OUT_BAD="$(render "${bad}")"; BAD_RC=$?
  if [[ "$BAD_RC" -eq 0 ]]; then
    no "${bad} is refused (render exited 0)"
  elif grep -qF 'add_header Content-Security-Policy' <<<"${OUT_BAD}"; then
    no "${bad} leaves no half-built header behind"
  else
    ok "${bad} is refused before a policy is built"
  fi
done

printf '\n== a report target that nothing answers is refused ==\n'
for bad in "CSP_REPORT_URI=/nope" "CSP_REPORT_URI=reports.example.org" "CSP_REPORT_URI=/csp report" "CSP_REPORT_URI=ftp://collector.example.org/csp"; do
  OUT_BAD="$(render "${bad}")"; BAD_RC=$?
  if [[ "$BAD_RC" -ne 0 ]] && ! grep -qF 'add_header Content-Security-Policy' <<<"${OUT_BAD}"; then
    ok "'${bad#CSP_REPORT_URI=}' is refused"
  else
    no "'${bad#CSP_REPORT_URI=}' is refused (rc ${BAD_RC})"
  fi
done
# An explicitly empty target takes the default rather than turning reporting off: the shipped
# config's `CSP_REPORT_URI = ""` is the state F-103 measured, and a policy with no target is the
# defect this leaf closes. The documented line still reads "empty sends no reports" — pending.
OUT_EMPTY="$(render CSP_REPORT_URI=)"
if [[ "$(count 'report-uri /csp-report' "${OUT_EMPTY}")" -eq "${HEADER_SITES}" ]]; then
  ok "an empty target falls back to the sink instead of disabling reports"
else
  no "an empty target falls back to the sink instead of disabling reports"
fi
OUT_COLLECTOR="$(render CSP_REPORT_URI=https://collector.example.org/csp)"
if [[ "$(count 'report-uri https://collector.example.org/csp' "${OUT_COLLECTOR}")" -eq "${HEADER_SITES}" ]]; then
  ok "an operator's own collector is carried through"
else
  no "an operator's own collector is carried through"
fi

printf '\n== switching the header off stays a deliberate act ==\n'
OUT_OFF="$(render CSP_ENABLED=0)"
if [[ "$(count 'add_header Content-Security-Policy' "${OUT_OFF}")" -eq 0 ]] \
  && grep -qF 'CSP_ENABLED=0' <<<"${OUT_OFF}"; then
  ok "CSP_ENABLED=0 removes the header and says why in the artifact"
else
  no "CSP_ENABLED=0 removes the header and says why in the artifact"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
