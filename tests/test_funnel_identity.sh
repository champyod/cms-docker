#!/usr/bin/env bash
# The funnel gateways must turn the published-port hop back into the end client.
#
# The defect this guards: tailscaled dials the published port from the host, so nginx sees
# loopback or the docker bridge gateway — never the end client. With no trust rule, every
# funnel request shares one peer address, so every peer-keyed control (rate limits, fail2ban)
# becomes a single global bucket, and one client's failures can remove the address that
# carries all funnel traffic.
#
# WHY the trust rule is safe against the end client: Tailscale SETS X-Forwarded-For to the
# address it saw (ipn/ipnlocal/serve.go:1162-1168) and strips incoming Tailscale-* headers,
# so the value cannot be chosen by the caller. The residual exposure is inside cms-network,
# where a container can influence rate-limit keys but not an origin's identity.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
SNIPPET="${REPO_ROOT}/scripts/__nginx_funnel_identity.sh"
RENDER="${REPO_ROOT}/scripts/__nginx-proxy-render.sh"
FUNNEL="${REPO_ROOT}/backend/target/debug/cms-funnel"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# `./cms funnel` is Rust now: build the binary when missing or stale, as the other Rust suites do.
if [[ ! -x "$FUNNEL" ]] || [[ -n "$(find "${REPO_ROOT}/backend/crates/cms-cli/src" -name '*.rs' -newer "$FUNNEL" -print -quit)" ]]; then
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-funnel ) || exit 1
fi

# --- gateway discovery ----------------------------------------------------------------------
# A default route as the kernel writes it: destination 00000000, gateway a little-endian u32.
printf '%s\n' \
  'Iface	Destination	Gateway 	Flags	RefCnt	Use	Metric	Mask		MTU	Window	IRTT' \
  'eth0	00000000	010011AC	0003	0	0	0	00000000	0	0	0' \
  'eth0	000011AC	00000000	0001	0	0	0	0000FFFF	0	0	0' > "${WORK}/route"

gw() { env -i PATH="$PATH" "$@" sh -c '. "$1"; funnel_gateway_ip "$2"' _ "$SNIPPET" "${WORK}/route" 2>&1; }

OUT="$(gw)"
if [[ "$OUT" == "172.17.0.1" ]]; then ok "the kernel route decodes to the gateway address"; else no "the kernel route decodes to the gateway address (got: $OUT)"; fi

OUT="$(gw FUNNEL_TRUST_GATEWAY=10.1.2.3)"
if [[ "$OUT" == "10.1.2.3" ]]; then ok "an explicit override wins"; else no "an explicit override wins (got: $OUT)"; fi

# An unreadable table must yield nothing: "trust everything" would be a spoofing hole.
OUT="$(gw -u FUNNEL_TRUST_GATEWAY)" 2>/dev/null
: > "${WORK}/empty"
OUT="$(env -i PATH=/usr/bin:/bin sh -c '. "$1"; funnel_gateway_ip "$2" || true' _ "$SNIPPET" "${WORK}/empty" 2>&1)"
if [[ -z "$OUT" ]]; then ok "an empty table yields no trusted hop"; else no "an empty table yields no trusted hop (got: $OUT)"; fi

# --- the emitted directives -----------------------------------------------------------------
emit() { env -i PATH="$PATH" "$@" sh -c '. "$1"; funnel_client_identity "$2"' _ "$SNIPPET" "${WORK}/route" 2>&1; }

OUT="$(emit)"
if printf '%s' "$OUT" | grep -q 'real_ip_header X-Forwarded-For;'; then ok "the client is read from the forwarded header"; else no "the client is read from the forwarded header"; fi
if printf '%s' "$OUT" | grep -q 'real_ip_recursive on;'; then ok "the chain is walked recursively"; else no "the chain is walked recursively"; fi
if printf '%s' "$OUT" | grep -q 'set_real_ip_from 127.0.0.1;'; then ok "loopback is trusted"; else no "loopback is trusted"; fi
if printf '%s' "$OUT" | grep -q "set_real_ip_from 172.17.0.1;"; then ok "the published-port hop is trusted"; else no "the published-port hop is trusted (got: $OUT)"; fi
if printf '%s' "$OUT" | grep -qE 'set_real_ip_from (0\.0\.0\.0|all|any)'; then no "no wildcard trust source is emitted"; else ok "no wildcard trust source is emitted"; fi

OUT="$(env -i PATH=/usr/bin:/bin sh -c '. "$1"; funnel_client_identity "$2"' _ "$SNIPPET" "${WORK}/empty" 2>&1)"
if printf '%s' "$OUT" | grep -q 'real_ip_header X-Forwarded-For;'; then ok "an unreadable hop still honours the header from loopback"; else no "an unreadable hop still honours the header from loopback"; fi
if printf '%s' "$OUT" | grep -q 'only the loopback hop is trusted'; then ok "it says which hop is missing"; else no "it says which hop is missing"; fi

# --- renderer wiring ------------------------------------------------------------------------
printf '\n== the renderer emits it in both gateways ==\n'
if grep -q 'nginx-funnel-identity.sh' "$RENDER"; then ok "the rules are sourced"; else no "the rules are sourced"; fi
count="$(grep -c '^\$FUNNEL_IDENTITY' "$RENDER")"
if [[ "$count" == "2" ]]; then ok "both funnel servers interpolate the block"; else no "both funnel servers interpolate the block (found $count)"; fi
# It must be built once, not per server, or the two gateways could drift.
count="$(grep -c 'FUNNEL_IDENTITY="\$(funnel_client_identity)"' "$RENDER")"
if [[ "$count" == "1" ]]; then ok "the block is built once"; else no "the block is built once (found $count)"; fi

# --- the status row -------------------------------------------------------------------------
printf '\n== funnel status reports what the proxy actually rendered ==\n'
mkdir -p "${WORK}/bin"
cat > "${WORK}/bin/docker" <<'STUB'
#!/bin/sh
case "$*" in
  *"/etc/nginx/conf.d/default.conf"*) cat "${CFG_FILE:-/dev/null}" 2>/dev/null; exit 0 ;;
esac
exit 0
STUB
chmod +x "${WORK}/bin/docker"
printf '#!/bin/sh\nexit 0\n' > "${WORK}/bin/tailscale"
chmod +x "${WORK}/bin/tailscale"

status_row() {
  env -i PATH="${WORK}/bin:${PATH}" HOME="${HOME:-/tmp}" CFG_FILE="$1" \
    "$FUNNEL" status 2>&1 | grep 'client identity' || true
}

cat > "${WORK}/good.conf" <<'EOF'
server {
    listen 8892;
    server_name _;
    set_real_ip_from 127.0.0.1;
    real_ip_header X-Forwarded-For;
    real_ip_recursive on;
}
server {
    listen 8893;
    server_name _;
    set_real_ip_from 127.0.0.1;
    real_ip_header X-Forwarded-For;
}
EOF
OUT="$(status_row "${WORK}/good.conf")"
if printf '%s' "$OUT" | grep -q 'PASS'; then ok "a correct render reports PASS"; else no "a correct render reports PASS (got: $OUT)"; fi

cat > "${WORK}/bad.conf" <<'EOF'
server {
    listen 8892;
    server_name _;
}
EOF
OUT="$(status_row "${WORK}/bad.conf")"
if printf '%s' "$OUT" | grep -q 'WARN.*8892'; then ok "a gateway without the rule is named"; else no "a gateway without the rule is named (got: $OUT)"; fi

cat > "${WORK}/nofunnel.conf" <<'EOF'
server {
    listen 8888;
    server_name _;
}
EOF
OUT="$(status_row "${WORK}/nofunnel.conf")"
if printf '%s' "$OUT" | grep -q 'NOT RENDERED'; then ok "funnel disabled is stated, not warned"; else no "funnel disabled is stated, not warned (got: $OUT)"; fi

OUT="$(status_row "${WORK}/absent.conf")"
if printf '%s' "$OUT" | grep -q 'UNKNOWN'; then ok "an unreadable render reports UNKNOWN, never PASS"; else no "an unreadable render reports UNKNOWN, never PASS (got: $OUT)"; fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
