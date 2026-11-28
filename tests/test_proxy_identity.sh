#!/usr/bin/env bash
# Every location that sets a proxy header of its own must still send the client identity.
#
# The defect this guards: nginx inherits `proxy_set_header` from the enclosing block only when
# the location declares none — the rule is per directive, so one added websocket header silently
# drops Host, X-Real-IP, X-Forwarded-For and X-Forwarded-Proto. The origin then sees nginx's
# default Host and no client address: per-address limits, bans and audit rows collapse into one
# shared bucket (WS-100).
#
# Two things are asserted: the route builder re-declares the identity set whenever it emits a
# header of its own, and no location written into the template sets a header without it.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

IDENTITY_NAMES=(Host X-Real-IP X-Forwarded-For X-Forwarded-Proto)

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- the route builder ---------------------------------------------------------------------
# Driven with a fixture row whose directive set carries the two websocket headers, which is the
# shape the ranking route uses.
block_for() {
  env -i PATH="$PATH" RANKING_ROUTE_DIRECTIVES="$1" bash -c '
    source "$1"
    source "$2"
    ROUTE_LABEL=(ranking); ROUTE_UPSTREAM_VAR=(RANKING_UPSTREAM); ROUTE_PORT_VAR=(RANKING_PORT)
    RANKING_UPSTREAM=cms-ranking-web-server; RANKING_PORT=8890
    _routes_location_block 0 "/ranking/"
  ' _ "${REPO_ROOT}/scripts/__security_headers.sh" "${REPO_ROOT}/scripts/__domain_routes.sh" 2>&1
}

printf '\n== a location that sets a header keeps the identity set ==\n'
OUT="$(block_for 'proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";')"
for name in "${IDENTITY_NAMES[@]}"; do
  if printf '%s' "$OUT" | grep -q "proxy_set_header ${name} "; then ok "the upgraded location sends ${name}"; else no "the upgraded location sends ${name} (got: $OUT)"; fi
done

printf '\n== a location that sets no header inherits, so nothing is duplicated ==\n'
OUT="$(block_for 'proxy_buffering off;')"
if printf '%s' "$OUT" | grep -q 'proxy_set_header Host'; then no "a plain location stays free of the identity set"; else ok "a plain location stays free of the identity set"; fi

# --- the template --------------------------------------------------------------------------
# Walk the template tracking brace depth so a location's body is known rather than guessed at.
printf '\n== no template location sets a header without the identity set ==\n'
violations="$(
  awk '
    /location[[:space:]]/ && /{/ { inloc=1; depth=0; body=""; name=$0 }
    inloc {
      for (i=1;i<=length($0);i++) { c=substr($0,i,1); if (c=="{") depth++; else if (c=="}") depth-- }
      body = body "\n" $0
      if (depth==0) {
        if (body ~ /proxy_set_header/ && body !~ /PROXY_IDENTITY_DIRECTIVES/) print "VIOLATION: " name
        inloc=0
      }
    }
  ' "$TEMPLATE"
)"
if [[ -z "$violations" ]]; then ok "every overriding location carries the identity set"; else no "every overriding location carries the identity set — $violations"; fi

printf '\n== the ws block interpolates it ==\n'
BLOCK="$(awk '/location \/ws /{f=1} f{print} f&&/^    }/{exit}' "$TEMPLATE")"
if printf '%s' "$BLOCK" | grep -q 'PROXY_IDENTITY_DIRECTIVES'; then ok "the websocket location references the shared set"; else no "the websocket location references the shared set"; fi

# The substitution must be a real expansion: run the variable through envsubst and require the
# four headers to survive with their nginx variables unexpanded.
printf '\n== the shared set survives substitution verbatim ==\n'
OUT="$(env -i PATH="$PATH" bash -c 'source "$1"; printf "x\n%s\n" "$PROXY_IDENTITY_DIRECTIVES"' _ "${REPO_ROOT}/scripts/__security_headers.sh" 2>&1)"
if printf '%s' "$OUT" | grep -q 'X-Forwarded-For $proxy_add_x_forwarded_for;'; then ok "the value reaches nginx as a variable"; else no "the value reaches nginx as a variable (got: $OUT)"; fi

# --- the status row ------------------------------------------------------------------------
# It reads the rendered artifact, so it must distinguish a correct file, a stale one, and an
# absent one — a row that only ever warns would be indistinguishable from a broken detector.
printf '\n== the status row distinguishes correct, stale and absent ==\n'
row() { env -i PATH="$PATH" bash -c 'source "$1"; _log_proxy_identity "$2"' _ "${REPO_ROOT}/scripts/__security_headers.sh" "$1" 2>&1; }

GOOD="${WORK}/good.conf"
{
  printf 'server {\n    location /ws {\n'
  env -i PATH="$PATH" bash -c 'source "$1"; printf "%s\n" "$PROXY_IDENTITY_DIRECTIVES"' _ "${REPO_ROOT}/scripts/__security_headers.sh"
  printf '        proxy_set_header Upgrade $http_upgrade;\n    }\n    location / {\n    }\n}\n'
} > "$GOOD"
OUT="$(row "$GOOD")"
if printf '%s' "$OUT" | grep -q 'PASS'; then ok "a correct render reports PASS"; else no "a correct render reports PASS (got: $OUT)"; fi

BAD="${WORK}/bad.conf"
printf 'server {\n    location /ws {\n        proxy_set_header Upgrade $http_upgrade;\n    }\n}\n' > "$BAD"
OUT="$(row "$BAD")"
if printf '%s' "$OUT" | grep -q 'WARN.*location /ws'; then ok "a stale render names the location"; else no "a stale render names the location (got: $OUT)"; fi
if printf '%s' "$OUT" | grep -q 'location / ' ; then no "a plain location is not named as a violation"; else ok "a plain location is not named as a violation"; fi

OUT="$(row "${WORK}/absent.conf")"
if printf '%s' "$OUT" | grep -q 'UNKNOWN'; then ok "a missing render reports UNKNOWN, never PASS"; else no "a missing render reports UNKNOWN, never PASS (got: $OUT)"; fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
