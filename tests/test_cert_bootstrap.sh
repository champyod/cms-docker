#!/usr/bin/env bash
# Exercises the real stand-in certificate path out of docker-compose.domain.yml.
#
# WS-110 split one entrypoint into two services: `cert-bootstrap` signs the stand-in
# and exits, `grader-nginx-proxy` only starts nginx. So the signing assertions drive
# the bootstrap and the start assertions drive the proxy — and the extractor stops
# at the next service key, because it previously kept reading past the proxy and
# could pick up `certbot`'s entrypoint, which never terminates (CERT_RETRY_ATTEMPTS=0).
# The path prefix is sandboxed and openssl/nginx/apk are stubbed; the LINEAGE
# computation, the conditional and the exec are the real code.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
COMPOSE="${REPO_ROOT}/docker-compose.domain.yml"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
LE_ROOT="${SANDBOX}/letsencrypt"
mkdir -p "${SANDBOX}/bin" "${LE_ROOT}"

OPENSSL_LOG="${SANDBOX}/openssl.log"
NGINX_LOG="${SANDBOX}/nginx.log"
APK_LOG="${SANDBOX}/apk.log"

# Stub openssl: record the call; for `req`, create the -keyout/-out files.
cat > "${SANDBOX}/bin/openssl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${OPENSSL_LOG:-/dev/null}"
keyout=""
out=""
prev=""
for arg in "$@"; do
  case "$prev" in
    -keyout) keyout="$arg" ;;
    -out) out="$arg" ;;
  esac
  prev="$arg"
done
if [[ "$1" == "req" ]]; then
  [[ -n "$keyout" ]] && : > "$keyout"
  [[ -n "$out" ]] && : > "$out"
fi
exit 0
STUB

# Stub nginx: record the invocation, succeed.
cat > "${SANDBOX}/bin/nginx" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${NGINX_LOG:-/dev/null}"
exit 0
STUB

# Stub apk: must never be reached while the openssl stub is on PATH.
cat > "${SANDBOX}/bin/apk" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${APK_LOG:-/dev/null}"
exit 0
STUB
chmod +x "${SANDBOX}/bin/openssl" "${SANDBOX}/bin/nginx" "${SANDBOX}/bin/apk"

# extract_entrypoint <service>: that service's entrypoint, folded and with the
# certificate path redirected into the sandbox. `entrypoint: >` (folded block) and
# `entrypoint: <scalar>` are both handled; reading stops at the next service key.
extract_entrypoint() {
  awk -v svc="$1" '
    $0 == "  " svc ":" { inside = 1; next }
    inside && /^  [A-Za-z0-9_-]+:$/ { exit }
    inside && /^    entrypoint: >/ { block = 1; next }
    inside && /^    entrypoint: / { sub(/^    entrypoint: /, ""); print; exit }
    block && /^      / { sub(/^      /, ""); print; next }
    block { exit }
  ' "$COMPOSE" \
    | tr '\n' ' ' \
    | sed -e 's/\$\$/$/g' -e "s|/etc/letsencrypt|${LE_ROOT}|g"
}

BOOTSTRAP_EP="$(extract_entrypoint cert-bootstrap)"
PROXY_EP="$(extract_entrypoint grader-nginx-proxy)"

[[ -n "$BOOTSTRAP_EP" ]] \
  && ok "cert-bootstrap entrypoint extracted" \
  || { no "cert-bootstrap entrypoint extracted"; exit 1; }
[[ -n "$PROXY_EP" ]] \
  && ok "grader-nginx-proxy entrypoint extracted" \
  || { no "grader-nginx-proxy entrypoint extracted"; exit 1; }

run_entrypoint() { # entrypoint cle dn ad od rd
  : > "$OPENSSL_LOG"
  : > "$NGINX_LOG"
  : > "$APK_LOG"
  env -i PATH="${SANDBOX}/bin:/usr/bin:/bin" \
    CERT_LINEAGE_DOMAIN="$2" DOMAIN_NAME="$3" ADMIN_DOMAIN="$4" \
    OJ_DOMAIN="$5" RANKING_DOMAIN="$6" \
    OPENSSL_LOG="$OPENSSL_LOG" NGINX_LOG="$NGINX_LOG" APK_LOG="$APK_LOG" \
    /bin/sh -c "$1"
}

# A: no cert -> the bootstrap signs the stand-in into the lineage directory.
run_entrypoint "$BOOTSTRAP_EP" "" "grader.example.org" "" "" ""
if grep -q -- "-keyout ${LE_ROOT}/live/grader.example.org/privkey.pem" "$OPENSSL_LOG" \
   && grep -q -- "-out ${LE_ROOT}/live/grader.example.org/fullchain.pem" "$OPENSSL_LOG"; then
  ok "no cert: stand-in signed into the lineage directory"
else
  no "no cert: stand-in signed into the lineage directory (got: $(head -n1 "$OPENSSL_LOG"))"
fi
if [[ ! -s "$NGINX_LOG" ]]; then
  ok "no cert: the bootstrap does not start nginx"
else
  no "no cert: the bootstrap does not start nginx"
fi
if [[ ! -s "$APK_LOG" ]]; then
  ok "no cert: apk not needed (openssl present)"
else
  no "no cert: apk not needed (openssl present)"
fi

# A2: the proxy starts nginx and never signs anything itself.
run_entrypoint "$PROXY_EP" "" "grader.example.org" "" "" ""
if grep -q "daemon off" "$NGINX_LOG"; then
  ok "no cert: proxy starts nginx"
else
  no "no cert: proxy starts nginx"
fi
if [[ ! -s "$OPENSSL_LOG" ]]; then
  ok "proxy never signs a certificate"
else
  no "proxy never signs a certificate (got: $(head -n1 "$OPENSSL_LOG"))"
fi

# B: certificate already exists -> no stand-in attempt.
run_entrypoint "$BOOTSTRAP_EP" "" "grader.example.org" "" "" ""
if [[ ! -s "$OPENSSL_LOG" ]]; then
  ok "cert present: no stand-in attempt"
else
  no "cert present: no stand-in attempt (got: $(head -n1 "$OPENSSL_LOG"))"
fi

# C: CERT_LINEAGE_DOMAIN wins, then DOMAIN_NAME, then ADMIN_DOMAIN.
run_entrypoint "$BOOTSTRAP_EP" "explicit.example.org" "grader.example.org" "" "" ""
if grep -q -- "${LE_ROOT}/live/explicit.example.org/" "$OPENSSL_LOG"; then
  ok "lineage: CERT_LINEAGE_DOMAIN wins"
else
  no "lineage: CERT_LINEAGE_DOMAIN wins"
fi
run_entrypoint "$BOOTSTRAP_EP" "" "" "admin.example.org" "" ""
if grep -q -- "${LE_ROOT}/live/admin.example.org/" "$OPENSSL_LOG"; then
  ok "lineage: falls back to ADMIN_DOMAIN"
else
  no "lineage: falls back to ADMIN_DOMAIN"
fi

# D: no domain configured -> nothing signed, the proxy still starts.
run_entrypoint "$BOOTSTRAP_EP" "" "" "" "" ""
if [[ ! -s "$OPENSSL_LOG" ]]; then
  ok "no domain: nothing signed"
else
  no "no domain: nothing signed"
fi
run_entrypoint "$PROXY_EP" "" "" "" "" ""
if grep -q "daemon off" "$NGINX_LOG"; then
  ok "no domain: proxy starts nginx"
else
  no "no domain: proxy starts nginx"
fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
