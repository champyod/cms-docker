#!/usr/bin/env bash
# Static and renderer checks for the hardened Caddy + CrowdSec + AppSec edge.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/edge-stack.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

sandbox() {
  local dir="$1"
  mkdir -p "${dir}/scripts/__lib" "${dir}/config/proxy"
  cp "${REPO_ROOT}/scripts/__edge_render.sh" "${dir}/scripts/"
  cp "${REPO_ROOT}/scripts/__lib/common.sh" "${dir}/scripts/__lib/"
  cp "${REPO_ROOT}/scripts/__admin_panel_target.sh" "${dir}/scripts/"
  cat > "${dir}/.env" <<'EOF'
DOMAIN_NAME=cms.example.org
ADMIN_DOMAIN=admin.example.org
RANKING_DOMAIN=ranking.example.org
OJ_DOMAIN=oj.example.org
CONTEST_UPSTREAM=cms-contest-web-server
CONTEST_LISTEN_PORT=8888
ADMIN_NEXT_LISTEN_PORT=3000
ADMIN_CLASSIC_UPSTREAM=cms-admin-web-server
ADMIN_LISTEN_PORT=8889
RANKING_UPSTREAM=cms-ranking-web-server
RANKING_LISTEN_PORT=8890
OJ_UPSTREAM=host.docker.internal
OJ_BACKEND_PORT=9000
ADMIN_ROUTE_PATH=/admin
ADMIN_PRIMARY_ROUTE_ENABLED=0
ADMIN_CLASSIC_ROUTE_PATH=/classic
PRIMARY_CLASSIC_ROUTE_PATH=
RANKING_ROUTE_PATH=/ranking
OJ_ROUTE_PATH=
PROXY_MAX_BODY_SIZE=100M
HSTS_MAX_AGE=31536000
HSTS_PRELOADED=0
UPSTREAM_TRUSTED_PROXIES=
FORWARDED_TRUST_MARKER=fixture-marker
EOF
}

echo "custom Caddy image is pinned, rootless and verified"
DOCKERFILE="${REPO_ROOT}/docker/caddy/Dockerfile"
if grep -qE '^FROM caddy:2\.11\.7-builder-alpine@sha256:[0-9a-f]{64} AS builder$' "$DOCKERFILE" \
  && grep -qE '^FROM caddy:2\.11\.7-alpine@sha256:[0-9a-f]{64}$' "$DOCKERFILE"; then
  ok "builder and runtime bases are digest-pinned Caddy 2.11.7"
else
  no "builder and runtime bases are digest-pinned Caddy 2.11.7"
fi
if grep -qF 'xcaddy build' "$DOCKERFILE" \
  && grep -qF 'caddy-crowdsec-bouncer/http@' "$DOCKERFILE" \
  && grep -qF 'caddy-crowdsec-bouncer/appsec@' "$DOCKERFILE" \
  && grep -qF 'caddy-ratelimit@' "$DOCKERFILE"; then
  ok "xcaddy builds the CrowdSec bouncer, AppSec and rate-limit modules"
else
  no "xcaddy builds the CrowdSec bouncer, AppSec and rate-limit modules"
fi
for module in crowdsec http.handlers.crowdsec http.handlers.appsec http.handlers.rate_limit; do
  if grep -qF "caddy list-modules | grep -qx '${module}'" "$DOCKERFILE"; then
    ok "build verifies module ${module}"
  else
    no "build verifies module ${module}"
  fi
done
if grep -qF 'setcap -r /usr/bin/caddy' "$DOCKERFILE" \
  && grep -qE '^USER 10001:10001$' "$DOCKERFILE"; then
  ok "image strips file capabilities and runs as 10001:10001"
else
  no "image strips file capabilities and runs as 10001:10001"
fi

echo "compose edge stack is hardened and mapped 80->8080 / 443->8443"
EDGE_COMPOSE="${REPO_ROOT}/docker-compose.edge.yml"
if grep -qF 'crowdsecurity/crowdsec:v1.8.3@sha256:' "$EDGE_COMPOSE"; then
  ok "CrowdSec image is tag@digest pinned"
else
  no "CrowdSec image is tag@digest pinned"
fi
caddy_block="$(awk '/^  caddy:$/{f=1} f{print} f&&/^  [a-z]/ && !/^  caddy:/{exit}' "$EDGE_COMPOSE")"
if grep -qF 'user: "10001:10001"' <<<"$caddy_block" \
  && grep -qF 'cap_drop:' <<<"$caddy_block" \
  && grep -qF 'ALL' <<<"$caddy_block" \
  && grep -qF 'read_only: true' <<<"$caddy_block"; then
  ok "Caddy runs rootless with all capabilities dropped and a read-only root"
else
  no "Caddy runs rootless with all capabilities dropped and a read-only root"
fi
if grep -qF '${DOMAIN_NGINX_HTTP_PORT:-80}:8080' <<<"$caddy_block" \
  && grep -qF '${DOMAIN_NGINX_HTTPS_PORT:-443}:8443' <<<"$caddy_block"; then
  ok "Caddy publishes host 80->8080 and 443->8443"
else
  no "Caddy publishes host 80->8080 and 443->8443"
fi
crowdsec_block="$(awk '/^  crowdsec:$/{f=1} f{print} f&&/^  [a-z]/ && !/^  crowdsec:/{exit}' "$EDGE_COMPOSE")"
if grep -qF 'BOUNCER_KEY_CADDY: ${CROWDSEC_BOUNCER_KEY:-}' <<<"$crowdsec_block" \
  && grep -qF 'appsec-virtual-patching' <<<"$crowdsec_block" \
  && grep -qF 'acquis.yaml:/etc/crowdsec/acquis.yaml:ro' <<<"$crowdsec_block"; then
  ok "CrowdSec registers the shared bouncer key and loads AppSec"
else
  no "CrowdSec registers the shared bouncer key and loads AppSec"
fi
if grep -qF 'enable_hard_fails' "${REPO_ROOT}/config/proxy/Caddyfile" \
  && grep -qF 'appsec_url http://crowdsec:7422' "${REPO_ROOT}/config/proxy/Caddyfile"; then
  ok "Caddy enables hard fails and inline AppSec by default"
else
  no "Caddy enables hard fails and inline AppSec by default"
fi

echo "Caddyfile carries TLS 1.3, strict headers and streaming"
CADDYFILE="${REPO_ROOT}/config/proxy/Caddyfile"
for pattern in 'protocols tls1.3' 'Strict-Transport-Security' 'X-Content-Type-Options nosniff' \
  'X-Frame-Options SAMEORIGIN' 'Referrer-Policy strict-origin-when-cross-origin' \
  'Permissions-Policy' '-Server' 'flush_interval -1' 'X-CMS-Trusted-Proxy' \
  'import /etc/caddy/sites.d/*.caddy' 'header_up X-Forwarded-For {remote_host}'; do
  if grep -qF -- "$pattern" "$CADDYFILE"; then
    ok "Caddyfile has ${pattern%% *}"
  else
    no "Caddyfile has ${pattern}"
  fi
done
if [[ -f "${REPO_ROOT}/config/proxy/sites.d/.gitkeep" ]] \
  && grep -qxF 'config/proxy/sites.d/*.caddy' "${REPO_ROOT}/.gitignore"; then
  ok "sites.d drop-ins are gitignored with a tracked placeholder"
else
  no "sites.d drop-ins are gitignored with a tracked placeholder"
fi

echo "renderer scopes AppSec body exemptions to upload routes"
TREE_A="${WORK}/direct"
sandbox "$TREE_A"
bash "${TREE_A}/scripts/__edge_render.sh" >/dev/null 2>&1 || no "renderer runs in direct-edge mode"
SITES_A="${TREE_A}/config/proxy/generated/sites.caddy"
if [[ -f "$SITES_A" ]]; then
  ok "renderer writes generated sites"
else
  no "renderer writes generated sites"
fi
contest_upload_block="$(awk '/route @contest_uploads \{/{f=1} f{print} f&&/^    }$/{exit}' "$SITES_A")"
if printf '%s\n' "$contest_upload_block" | grep -qF 'crowdsec' \
  && printf '%s\n' "$contest_upload_block" | grep -qF 'rate_limit' \
  && printf '%s\n' "$contest_upload_block" | grep -qF 'request_body' \
  && ! printf '%s\n' "$contest_upload_block" | grep -qF 'appsec'; then
  ok "contest upload route keeps bouncer, body cap and rate limit without AppSec"
else
  no "contest upload route keeps bouncer, body cap and rate limit without AppSec"
fi
admin_upload_block="$(awk '/route @admin_uploads \{/{f=1} f{print} f&&/^    }$/{exit}' "$SITES_A")"
if printf '%s\n' "$admin_upload_block" | grep -qF 'crowdsec' \
  && printf '%s\n' "$admin_upload_block" | grep -qF 'rate_limit' \
  && printf '%s\n' "$admin_upload_block" | grep -qF 'request_body' \
  && ! printf '%s\n' "$admin_upload_block" | grep -qF 'appsec'; then
  ok "panel testcase/statement/attachment uploads skip AppSec body inspection"
else
  no "panel testcase/statement/attachment uploads skip AppSec body inspection"
fi
fallback_block="$(awk '/route \{/{f=1} f{print} f&&/^    }$/{exit}' "$SITES_A" | head -20)"
if printf '%s\n' "$fallback_block" | grep -qF 'appsec'; then
  ok "default route keeps inline AppSec"
else
  no "default route keeps inline AppSec"
fi
proxy_count="$(grep -cF 'reverse_proxy ' "$SITES_A" || true)"
marker_count="$(grep -cF 'import cms_forward_headers' "$SITES_A" || true)"
if [[ "$proxy_count" -gt 0 && "$proxy_count" -eq "$marker_count" ]]; then
  ok "every proxied CMS upstream imports the marker/identity headers (${marker_count}/${proxy_count})"
else
  no "every proxied CMS upstream imports the marker/identity headers (${marker_count}/${proxy_count})"
fi
if grep -qF 'max_size 104857600' "$SITES_A" && ! grep -qF 'max_size 100M' "$SITES_A"; then
  ok "body-size cap is rendered as Caddy bytes from PROXY_MAX_BODY_SIZE"
else
  no "body-size cap is rendered as Caddy bytes from PROXY_MAX_BODY_SIZE"
fi
if grep -qF 'import cms_proxy_direct' "$SITES_A" && ! grep -qF 'cms_proxy_trusted' "$SITES_A"; then
  ok "default direct edge overwrites X-Forwarded-For with {remote_host}"
else
  no "default direct edge overwrites X-Forwarded-For with {remote_host}"
fi
if ! grep -qF 'trusted_proxies' "${TREE_A}/config/proxy/generated/global.caddy"; then
  ok "default direct edge trusts no upstream range blindly"
else
  no "default direct edge trusts no upstream range blindly"
fi

echo "optional UPSTREAM_TRUSTED_PROXIES renders trusted XFF"
TREE_B="${WORK}/trusted"
sandbox "$TREE_B"
sed -i 's/^UPSTREAM_TRUSTED_PROXIES=.*/UPSTREAM_TRUSTED_PROXIES=198.51.100.0\/24,203.0.113.7/' "${TREE_B}/.env"
bash "${TREE_B}/scripts/__edge_render.sh" >/dev/null 2>&1
if grep -qF 'trusted_proxies static 198.51.100.0/24 203.0.113.7' "${TREE_B}/config/proxy/generated/global.caddy" \
  && grep -qF 'import cms_proxy_trusted' "${TREE_B}/config/proxy/generated/sites.caddy" \
  && grep -qF 'key {client_ip}' "${TREE_B}/config/proxy/generated/sites.caddy"; then
  ok "configured CIDRs are trusted and client_ip is used"
else
  no "configured CIDRs are trusted and client_ip is used"
fi

echo "external-proxy mode skips host ports and prints the header contract"
TREE_C="${WORK}/contract"
mkdir -p "${TREE_C}/scripts/__lib" "${TREE_C}/bin"
cp "${REPO_ROOT}/scripts/__edge.sh" "${TREE_C}/scripts/"
cp "${REPO_ROOT}/scripts/__lib/common.sh" "${TREE_C}/scripts/__lib/"
printf 'PROXY_MODE=external\n' > "${TREE_C}/.env"
cat > "${TREE_C}/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${DOCKER_CALLS:?}"
exit 0
STUB
chmod +x "${TREE_C}/bin/docker"
contract="$(PATH="${TREE_C}/bin:${PATH}" bash "${TREE_C}/scripts/__edge.sh" contract 2>&1)"
for header in Host X-Forwarded-For X-Forwarded-Proto X-CMS-Trusted-Proxy; do
  if grep -qF "${header}" <<<"$contract"; then ok "contract names ${header}"; else no "contract names ${header}"; fi
done
if grep -qF '127.0.0.1:8888' <<<"$contract"; then
  ok "contract names the loopback CMS upstream"
else
  no "contract names the loopback CMS upstream"
fi
: > "${TREE_C}/docker.calls"
if PATH="${TREE_C}/bin:${PATH}" DOCKER_CALLS="${TREE_C}/docker.calls" PROXY_MODE=external \
  bash "${TREE_C}/scripts/__edge.sh" up > "${TREE_C}/up.log" 2>&1 \
  && [[ ! -s "${TREE_C}/docker.calls" ]] \
  && grep -qF 'no host 80/443 ports are bound' "${TREE_C}/up.log"; then
  ok "external mode starts no proxy and binds no host 80/443"
else
  no "external mode starts no proxy and binds no host 80/443"
fi
if grep -qF 'PROXY_MODE = "caddy"' "${REPO_ROOT}/config.toml.example" \
  && grep -qF 'UPSTREAM_TRUSTED_PROXIES = ""' "${REPO_ROOT}/config.toml.example" \
  && grep -qF 'CROWDSEC_BOUNCER_KEY = ""' "${REPO_ROOT}/config.toml.example"; then
  ok "config keys exist for mode, trusted proxies and bouncer key"
else
  no "config keys exist for mode, trusted proxies and bouncer key"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
