#!/bin/sh
# The client-identity trust rules for the Tailscale Funnel gateways.
#
# WHY this exists as a shared definition: the funnel servers are rendered by the contest proxy at
# container start, and the same rules have to be asserted by a test, so the logic lives in a file
# that can be sourced on its own rather than inline in a script that ends by exec'ing nginx.
#
# WHY trust the hop at all: tailscaled dials the published port from the host, and on Linux a
# published port reaches the container either from loopback (docker-proxy disabled) or from the
# bridge gateway (docker-proxy enabled). Neither is the end client, so without a trust rule every
# funnel request shares one peer address and every peer-keyed control — rate limits, fail2ban —
# becomes a single global bucket.
#
# WHY this is not a spoofing hole for the end client: Tailscale SETS X-Forwarded-For to the
# address it saw (ipn/ipnlocal/serve.go:1162-1168) and strips incoming Tailscale-* headers
# (:1172-1178), so a client cannot choose the value. The remaining exposure is inside
# cms-network: a container that reaches the gateway directly can influence rate-limit keys. It
# cannot fake an origin identity, because the X-CMS-Trusted-Proxy marker still gates those.

# The container's default gateway, i.e. the hop that delivers a published port.
#
# Order of evidence: an explicit override, then iproute2, then the kernel routing table. The
# kernel table stores the gateway as a little-endian u32 in hex, so the byte pairs are read
# right-to-left. An unreadable or absent table yields nothing, which the caller must treat as
# "loopback only", never as "trust everything".
funnel_gateway_ip() {
  if [ -n "${FUNNEL_TRUST_GATEWAY:-}" ]; then
    printf '%s' "${FUNNEL_TRUST_GATEWAY}"
    return 0
  fi

  # A caller that names a route file gets that file, so the decision is reproducible: a test,
  # or an operator reproducing a host's table, must not silently read the running kernel's.
  if [ "$#" -gt 0 ] && [ -r "$1" ]; then
    _parse_route_file "$1"
    return $?
  fi
  _route_file="${1:-/proc/net/route}"

  if command -v ip >/dev/null 2>&1; then
    _gw=$(ip -4 route show default 2>/dev/null | awk '{ for (i = 1; i <= NF; i++) if ($i == "via") { print $(i + 1); exit } }')
    if [ -n "${_gw:-}" ]; then
      printf '%s' "${_gw}"
      return 0
    fi
  fi

  [ -r "${_route_file}" ] || return 1
  _parse_route_file "${_route_file}"
}

# One decoder for both paths: the kernel stores the gateway as a little-endian u32 in hex, so
# the byte pairs are read right-to-left.
_parse_route_file() {
  awk '
    function hexval(c,   u) { u = "0123456789ABCDEF"; return index(u, toupper(c)) - 1 }
    function pair(a, b)     { return hexval(a) * 16 + hexval(b) }
    $2 == "00000000" && $3 != "00000000" {
      h = $3
      printf "%d.%d.%d.%d", pair(substr(h,7,1), substr(h,8,1)), pair(substr(h,5,1), substr(h,6,1)), \
                            pair(substr(h,3,1), substr(h,4,1)), pair(substr(h,1,1), substr(h,2,1))
      exit
    }
  ' "$1"
}

# The nginx directives that make the client address the one tailscaled asserted. Loopback is
# always trusted because it is the hop under one docker mode; the gateway is added only when it
# can be read, so a host that cannot report it still gets the other mode right instead of
# silently trusting nothing.
funnel_client_identity() {
  _gw=$(funnel_gateway_ip "${1:-/proc/net/route}" 2>/dev/null || true)
  printf '    # The hop that delivers the published port, not the end client.\n'
  printf '    set_real_ip_from 127.0.0.1;\n'
  if [ -n "${_gw}" ]; then
    printf '    set_real_ip_from %s;\n' "${_gw}"
  else
    printf '    # default gateway unreadable: only the loopback hop is trusted\n'
  fi
  printf '    real_ip_header X-Forwarded-For;\n'
  printf '    real_ip_recursive on;\n'
}
