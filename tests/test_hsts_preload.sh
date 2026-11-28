#!/usr/bin/env bash
# The HSTS header claims browser-list enrollment only when the operator says it is enrolled.
#
# The defect this guards: `preload` in a Strict-Transport-Security header is a promise that a
# browser already enforces HTTPS for the host before the first visit. A server cannot keep that
# promise by itself — enrollment lives in the browsers' shared list — so a token emitted without
# an entry behind it is a claim with nothing behind it, the same shape as the OCSP stapling
# directive that could never fire (WS-27).
#
# WHY the lever is a setting and not a lookup: one commit must render one header. A renderer
# that asks a third party can emit a different security header on two renders of the same tree,
# and it cannot be reviewed by reading the config. So the value is declared, defaults to 0
# (claim nothing beyond what is enforced), and anything that is not 1 is treated as 0.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
HEADERS="${REPO_ROOT}/scripts/__security_headers.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# OCSP_CERT_PATH points at a path that does not exist, so the stapling branch stays neutral and
# cannot introduce a variable of its own.

# render <env assignments...> — asserts what one render of the real builder emits.
# HSTS_MAX_AGE is never set here: `env` takes the first assignment, so a case that passes it
# must not race a default or the loser would be silently ignored.
render() {
  env CERT_LINEAGE_DOMAIN=grader.example.org OCSP_CERT_PATH="${WORK}/none.pem" "$@" \
    bash -c 'source "$1"; _security_headers_build; printf "%s\n" "$HSTS_HEADER"; printf "PRELOADED=%s\n" "$HSTS_PRELOADED"' _ "$HEADERS" 2>&1
}
# render_unset <VAR> — `env -u` must come BEFORE the assignments it accompanies, so a case that
# asserts a default needs its own entry point rather than a flag smuggled through `render`.
render_unset() {
  env -u "$1" CERT_LINEAGE_DOMAIN=grader.example.org OCSP_CERT_PATH="${WORK}/none.pem" \
    bash -c 'source "$1"; _security_headers_build; printf "%s\n" "$HSTS_HEADER"; printf "PRELOADED=%s\n" "$HSTS_PRELOADED"' _ "$HEADERS" 2>&1
}

printf '\n== the default claims nothing beyond what is enforced ==\n'
OUT="$(render_unset HSTS_PRELOADED)"
if printf '%s' "$OUT" | grep -q 'preload'; then no "an unset lever must not claim preload"; else ok "an unset lever must not claim preload"; fi
if printf '%s' "$OUT" | grep -q 'max-age=31536000; includeSubDomains"'; then ok "the header keeps the enforced policy only"; else no "the header keeps the enforced policy only (got: $OUT)"; fi
if printf '%s' "$OUT" | grep -q 'PRELOADED=0'; then ok "the state is reported as not claimed"; else no "the state is reported as not claimed"; fi

printf '\n== the operator can declare enrollment ==\n'
OUT="$(HSTS_PRELOADED=1 render)"
if printf '%s' "$OUT" | grep -q 'includeSubDomains; preload'; then ok "the lever adds the token"; else no "the lever adds the token (got: $OUT)"; fi
if printf '%s' "$OUT" | grep -q 'PRELOADED=1'; then ok "the state is reported as claimed"; else no "the state is reported as claimed"; fi
# Order matters: the token must follow includeSubDomains or the directive is unparsable.
if printf '%s' "$OUT" | grep -q 'max-age=[0-9]*; includeSubDomains; preload"'; then ok "the token follows the directives it qualifies"; else no "the token follows the directives it qualifies"; fi

printf '\n== anything that is not 1 fails closed ==\n'
OUT="$(HSTS_PRELOADED=0 render)"
if printf '%s' "$OUT" | grep -q 'preload'; then no "explicit 0 must not claim preload"; else ok "explicit 0 must not claim preload"; fi
OUT="$(HSTS_PRELOADED=yes render)"
if printf '%s' "$OUT" | grep -q 'preload'; then no "a malformed value must not claim preload"; else ok "a malformed value must not claim preload"; fi
OUT="$(HSTS_PRELOADED=2 render)"
if printf '%s' "$OUT" | grep -q 'preload'; then no "value 2 must not claim preload"; else ok "value 2 must not claim preload"; fi

printf '\n== one commit renders one header ==\n'
A="$(HSTS_PRELOADED=1 render)"
B="$(HSTS_PRELOADED=1 render)"
if [[ "$A" == "$B" ]]; then ok "two renders of the same tree agree"; else no "two renders of the same tree agree"; fi
# The renderer must not reach the network at all: a claim cannot depend on a third party being up.
if grep -q 'hstspreload\|curl' "$HEADERS"; then no "the renderer performs no network lookup"; else ok "the renderer performs no network lookup"; fi

printf '\n== the max-age is always present and comes from the lever ==\n'
OUT="$(HSTS_MAX_AGE=300 render)"
if printf '%s' "$OUT" | grep -q 'max-age=300;'; then ok "the max-age follows its lever"; else no "the max-age follows its lever"; fi
# A standalone source with no environment must still emit a valid, non-empty directive.
OUT="$(render_unset HSTS_MAX_AGE)"
if printf '%s' "$OUT" | grep -q 'max-age=[0-9]'; then ok "a missing max-age defaults to a valid value"; else no "a missing max-age defaults to a valid value"; fi

printf '\n== the preview reports the policy the renderer produces ==\n'
# The status row reads this helper, so it must return the value inside the quotes rather than
# the nginx directive, and it must follow the same lever as the header itself.
preview() {
  env "$@" bash -c 'source "$1"; _security_headers_build >/dev/null 2>&1; _hsts_header_preview' _ "$HEADERS" 2>&1
}
OUT="$(preview HSTS_PRELOADED=0)"
if [[ "$OUT" == "max-age=31536000; includeSubDomains" ]]; then ok "the preview returns the bare policy"; else no "the preview returns the bare policy (got: $OUT)"; fi
OUT="$(preview HSTS_PRELOADED=1)"
if [[ "$OUT" == "max-age=31536000; includeSubDomains; preload" ]]; then ok "the preview follows the lever"; else no "the preview follows the lever (got: $OUT)"; fi

printf '\n== the status row reports the served policy, not the config ==\n'
# The row is the detection signal: it must name the policy the renderer produces and warn when
# the max-age is below the one-year floor a preload submission requires.
row() {
  env "$@" bash -c 'source "$1"; _log_hsts_policy' _ "$HEADERS" 2>&1
}
OUT="$(row HSTS_PRELOADED=0)"
if printf '%s' "$OUT" | grep -q 'PASS.*no preload claim'; then ok "the row reports the unclaimed policy"; else no "the row reports the unclaimed policy (got: $OUT)"; fi
OUT="$(row HSTS_PRELOADED=1)"
if printf '%s' "$OUT" | grep -q 'preload claimed'; then ok "the row reports the claimed policy"; else no "the row reports the claimed policy (got: $OUT)"; fi
OUT="$(row HSTS_MAX_AGE=300)"
if printf '%s' "$OUT" | grep -q 'WARN'; then ok "a max-age below one year warns"; else no "a max-age below one year warns (got: $OUT)"; fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
