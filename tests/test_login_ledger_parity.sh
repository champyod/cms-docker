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

# WHY: both replayers must see a fresh database from the panel's real DDL, on a
# disposable PostgreSQL 15 server with credentials nobody else can use.

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
IMAGE="${CMS_POSTGRES_IMAGE:-postgres:15-alpine@sha256:e18480a22d6e48f4d816a6696769b1ec09ac73a824c5649e49c7d8b684913f3d}"
SCENARIO="${REPO_ROOT}/scripts/parity/login_ledger_scenario.json"
ORACLE="${REPO_ROOT}/admin-panel/scripts/parity/login_ledger.ts"
REPORT="${REPO_ROOT}/scripts/parity/login_ledger.py"
BINARY="${REPO_ROOT}/backend/target/debug/security_block_replay"
NAME="s9e1-ledger-parity-$$-${RANDOM}"
USER_NAME="cms_s9e1_$$"
DATABASES=("cms_test_oracle_$$_${RANDOM}" "cms_test_rust_$$_${RANDOM}")

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

cleanup() {
    trap - EXIT INT TERM
    if docker container inspect "$NAME" >/dev/null 2>&1; then
        if ! docker rm -f "$NAME" >/dev/null 2>&1; then
            printf 'FAIL: could not remove the disposable container\n' >&2
            exit 1
        fi
        return
    fi
    if docker ps -a --format '{{.Names}}' | grep -qxF "$NAME"; then
        printf 'FAIL: the disposable container exists but cannot be inspected\n' >&2
        exit 1
    fi
}
trap cleanup EXIT INT TERM

command -v docker >/dev/null 2>&1 || fail 'docker is required'
command -v bun >/dev/null 2>&1 || fail 'bun is required'
docker image inspect "$IMAGE" >/dev/null 2>&1 || fail "image $IMAGE is missing"
[ -f "$REPO_ROOT/admin-panel/node_modules/@prisma/client/package.json" ] ||
    fail 'the pinned admin-panel dependencies are missing; install them first'
if ! (cd "$REPO_ROOT/backend" && cargo build -p cms-db --bin security_block_replay); then
    fail 'security_block_replay did not build'
fi
[ -x "$BINARY" ] || fail 'security_block_replay is missing after the build'

PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')" ||
    fail 'could not choose a loopback port'
PASSWORD="$(openssl rand -hex 18)" || fail 'could not generate disposable credentials'
ORACLE_URL="postgresql://${USER_NAME}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASES[0]}"
RUST_URL="postgresql://${USER_NAME}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASES[1]}"

docker run -d --name "$NAME" -p "127.0.0.1:${PORT}:5432" \
    -e "POSTGRES_USER=${USER_NAME}" -e "POSTGRES_PASSWORD=${PASSWORD}" \
    -e POSTGRES_DB=postgres "$IMAGE" >/dev/null || fail 'the disposable server did not start'

ready=0
for _ in $(seq 1 150); do
    if docker exec "$NAME" pg_isready -h 127.0.0.1 -p 5432 -U "$USER_NAME" >/dev/null 2>&1; then
        ready=1
        break
    fi
    sleep 0.2
done
[ "$ready" -eq 1 ] || fail 'the disposable server never answered'

prepare() {
    local database="$1"
    docker exec "$NAME" dropdb -U "$USER_NAME" --if-exists "$database" >/dev/null 2>&1 ||
        return 1
    docker exec "$NAME" createdb -U "$USER_NAME" "$database" >/dev/null || return 1
    local migration
    for migration in 20261009120000_security_blocks 20261014030000_login_surfaces; do
        docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -U "$USER_NAME" -d "$database" -f - \
            < "${REPO_ROOT}/admin-panel/prisma/migrations/${migration}/migration.sql" \
            >/dev/null || return 1
    done
}

for run in 1 2; do
    prepare "${DATABASES[0]}" || fail "oracle database could not be prepared on run $run"
    prepare "${DATABASES[1]}" || fail "Rust database could not be prepared on run $run"
    printf 'run %d: replaying the shared login-ledger scenario\n' "$run"
    CMS_LEDGER_PARITY_URL="$ORACLE_URL" CMS_DB_TEST_URL="$RUST_URL" \
        python3 "$REPORT" --scenario "$SCENARIO" --oracle "$ORACLE" \
        --binary "$BINARY" --panel "${REPO_ROOT}/admin-panel" ||
        fail "login-ledger parity on run $run"
done

printf 'PASS: two login-ledger parity replays matched\n'
exit 0
