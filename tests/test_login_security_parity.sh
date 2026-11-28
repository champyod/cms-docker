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

# WHY: parity evidence needs one disposable store seen by both replayers.

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
IMAGE="${CMS_IMAGE:-cms-parity:local}"
REDIS_IMAGE='redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe'
SCENARIO='/lane/scripts/parity/login_security_scenario.json'
HARNESS='/lane/scripts/parity/login_security.py'
BINARY='/lane/backend/target/debug/cms-security-replay'
NAME="s9e0-parity-$$-$RANDOM"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

if ! command -v docker >/dev/null 2>&1; then
    fail 'docker is required'
fi
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    fail "image $IMAGE is missing"
fi
if ! docker image inspect "$REDIS_IMAGE" >/dev/null 2>&1; then
    fail 'the pinned disposable Redis image is missing'
fi

PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')" \
    || fail 'could not choose a loopback port'
URL="redis://127.0.0.1:${PORT}/15"

cleanup() {
    trap - EXIT INT TERM
    if docker container inspect "$NAME" >/dev/null 2>&1; then
        if docker rm -f "$NAME" >/dev/null; then
            return
        fi
        printf 'FAIL: could not remove disposable container\n' >&2
        exit 1
    fi
    if docker ps -a --format '{{.Names}}' | grep -qxF "$NAME"; then
        printf 'FAIL: container exists but cannot be inspected\n' >&2
        exit 1
    fi
}
trap cleanup EXIT INT TERM

if ! (cd "$REPO_ROOT/backend" && cargo build -p cms-security --bin cms-security-replay); then
    fail 'cms-security-replay did not build'
fi

if ! docker run -d --name "$NAME" --network host "$REDIS_IMAGE" \
        redis-server --port "$PORT" --bind 127.0.0.1 --save '' --appendonly no \
        >/dev/null; then
    fail 'the disposable Redis container did not start'
fi

ready=0
for _ in $(seq 1 100); do
    if docker exec "$NAME" redis-cli -p "$PORT" ping 2>/dev/null | grep -q PONG; then
        ready=1
        break
    fi
    sleep 0.1
done
[ "$ready" -eq 1 ] || fail 'the disposable Redis never answered PING'

for run in 1 2; do
    printf 'run %d: replaying login security on database 15\n' "$run"
    if ! docker run --rm --network host -v "$REPO_ROOT:/lane:ro" \
            -e "CMS_REDIS_TEST_URL=$URL" "$IMAGE" \
            python3 "$HARNESS" --scenario "$SCENARIO" --binary "$BINARY"; then
        fail "parity replay run $run"
    fi
done

printf 'PASS: two login-security parity replays matched\n'
exit 0
