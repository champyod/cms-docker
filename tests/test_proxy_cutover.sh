#!/usr/bin/env bash

# Contest Management System - http://cms-dev.github.io/
# Copyright © 2026
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as
# published by the Free Software Foundation, either version 3 of the
# License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.

# test_proxy_cutover.sh: the permanent repository cutover gate.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
IMAGE="${CMS_IMAGE:-cms-parity:local}"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf 'PASS: %s\n' "$1"; }
no() { fail=$((fail + 1)); printf 'FAIL: %s\n' "$1"; }

has() {
    local label="$1" file="$2" pattern="$3"
    if grep -qF -- "$pattern" "$REPO_ROOT/$file"; then
        ok "$label"
    else
        no "$label (missing $pattern in $file)"
    fi
}

lacks() {
    local label="$1" file="$2" pattern="$3"
    if grep -qF -- "$pattern" "$REPO_ROOT/$file"; then
        no "$label (unexpected $pattern in $file)"
    else
        ok "$label"
    fi
}

service_block() {
    awk -v service="$1" '
      $0 == "  " service ":" { inside = 1; next }
      inside && /^  [^ ]/ { exit }
      inside { print }
    ' "$REPO_ROOT/docker-compose.yml"
}

block_has() {
    local label="$1" service="$2" pattern="$3"
    if service_block "$service" | grep -qF -- "$pattern"; then
        ok "$label"
    else
        no "$label (missing $pattern in $service)"
    fi
}

block_lacks() {
    local label="$1" service="$2" pattern="$3"
    if service_block "$service" | grep -qF -- "$pattern"; then
        no "$label (unexpected $pattern in $service)"
    else
        ok "$label"
    fi
}

has "Dockerfile builds cms-proxy" Dockerfile \
    "cargo build --release --package cms-proxy --bin cms-proxy"
has "Dockerfile copies cms-proxy" Dockerfile \
    "/build/target/release/cms-proxy /home/cmsuser/cms/bin/cms-proxy"

for key in DATABASE_URL RPC_SECRET PROXY_SERVICE_PORT PROXY_SERVICE_SHARD CONTEST_ID; do
    block_has "proxy-service exports $key" proxy-service "$key:"
done
block_lacks "proxy-service drops CMS_CONFIG" proxy-service "      CMS_CONFIG:"
block_lacks "proxy-service drops SERVICE_TYPE" proxy-service "      SERVICE_TYPE:"
block_lacks "proxy-service drops SERVICE_SHARD" proxy-service "      SERVICE_SHARD:"
block_has "proxy-service uses the direct exec form" proxy-service 'command: ["cms-proxy"]'
block_lacks "proxy-service drops the shell wrapper" proxy-service "sh -c"
block_has "proxy-service publishes the configured container port" proxy-service \
    '127.0.0.1}:28600:${PROXY_SERVICE_PORT:-28600}"'
block_has "proxy-service healthcheck uses pgrep" proxy-service 'pgrep", "-x", "cms-proxy'
block_lacks "proxy-service healthcheck drops python3" proxy-service python3
block_lacks "proxy-service healthcheck drops shell TCP probe" proxy-service CMD-SHELL
block_has "scoring notifies cms-proxy" scoring-service PROXY_SERVICE_ADDR

for key in PROXY_SERVICE_PORT PROXY_SERVICE_ADDR; do
    has "config.toml.example registers $key" config.toml.example "$key"
    has "update engine registers $key" scripts/__update_engine.sh "|$key|"
done
lacks "parity config keeps [proxy_service].rankings" scripts/parity/parity.py \
    'rankings = []'

rendered="$(mktemp "${TMPDIR:-/tmp}/cms-cutover-compose.XXXXXX")"
trap 'rm -f -- "$rendered"' EXIT
if env POSTGRES_PASSWORD=cutover-gate RPC_SECRET=cutover-gate \
        docker compose -f "$REPO_ROOT/docker-compose.yml" \
        --profile core --profile contest --profile proxy config \
        >"$rendered" 2>/dev/null; then
    if grep -qF 'PROXY_SERVICE_PORT: "28600"' "$rendered" && \
            grep -qF 'PROXY_SERVICE_ADDR: cms-proxy-service:28600' "$rendered"; then
        ok "docker compose config renders the proxy keys"
    else
        no "docker compose config renders the proxy keys"
    fi
else
    no "docker compose config renders the proxy keys"
fi

if [[ -z "${CMS_DB_TEST_URL:-}" ]]; then
    no "CMS_DB_TEST_URL is required for the parity harness"
    printf '\n%s passed, %s failed\n' "$pass" "$fail"
    exit 1
fi

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    no "CMS_IMAGE $IMAGE is not present locally"
    printf '\n%s passed, %s failed\n' "$pass" "$fail"
    exit 1
fi
ok "CMS_IMAGE $IMAGE is present locally"

run_args=(docker run --rm --network host -e CMS_DB_TEST_URL
          -e CMS_SCHEMA=/tmp/cms-schema.sql
          -v "$REPO_ROOT/dev/fixtures/cms_schema.sql:/tmp/cms-schema.sql:ro")
if [[ -n "${CMS_PROXY_BIN:-}" ]]; then
    run_args+=(-v "${CMS_PROXY_BIN}:/tmp/cms-proxy-under-test:ro"
               -e CMS_PROXY_BIN=/tmp/cms-proxy-under-test)
fi
run_args+=("$IMAGE" python3 /home/cmsuser/src/scripts/parity/proxy_projection.py)

if "${run_args[@]}"; then
    ok "seven-table projection parity passed in $IMAGE"
else
    no "seven-table projection parity passed in $IMAGE"
fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
