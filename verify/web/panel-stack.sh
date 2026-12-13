#!/usr/bin/env bash
# R.6.5 throwaway panel stack: the published panel image over a database built by the Rust
# migration set, so its answers can be captured or replayed. The stack is removed on exit, and
# the run fails if anything survives it.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly MIGRATIONS="$ROOT/backend/crates/cms-migrate/migrations"

readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly PANEL_IMAGE="${CMS_PANEL_IMAGE:-ghcr.io/champyod/cms-docker-admin-panel:major-admin-panel}"
readonly PORT="${CMS_PANEL_PORT:-28991}"
readonly NET="cms-web-net"
readonly VOL="cms-web-db"
readonly DB="cms-web-db"
readonly PANEL="cms-web-panel"
readonly USER="cmsuser"
readonly PASS="cmspassword"
readonly NAME="cmsdb"

export BASE="http://127.0.0.1:$PORT"

cleanup() {
  docker stop --time 10 "$PANEL" >/dev/null 2>&1 || true
  docker stop --time 10 "$DB" >/dev/null 2>&1 || true
  docker rm -f "$PANEL" >/dev/null 2>&1 || true
  docker rm -f "$DB" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "panel-stack: $1" >&2
  exit 2
}

wait_for_db() {
  local tries=0
  until docker exec "$DB" psql -U "$USER" -d "$NAME" -tAc 'select 1' >/dev/null 2>&1; do
    tries=$((tries + 1))
    if [[ "$tries" -gt 60 ]]; then
      fail "database did not become ready"
    fi
    sleep 1
  done
}

apply_migrations() {
  local file
  for file in "$MIGRATIONS"/*.sql; do
    docker exec -i "$DB" psql -U "$USER" -d "$NAME" -v ON_ERROR_STOP=1 -q < "$file" ||
      fail "$(basename "$file") did not apply"
  done
}

wait_for_panel() {
  local tries=0
  while [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/api/users" 2>/dev/null)" == "000" ]]; do
    tries=$((tries + 1))
    if [[ "$tries" -gt 60 ]]; then
      docker logs --tail 20 "$PANEL" >&2 || true
      fail "the panel did not answer on $BASE"
    fi
    sleep 1
  done
}

verify_removed() {
  local leftovers
  leftovers="$(docker ps -a --format '{{.Names}}' | grep -E "^(${PANEL}|${DB})$" || true)"
  [[ -z "$leftovers" ]] || fail "the stack left containers behind: $leftovers"
  docker volume ls --format '{{.Name}}' | grep -qx "$VOL" && fail "the stack left the volume $VOL"
  docker network ls --format '{{.Name}}' | grep -qx "$NET" && fail "the stack left the network $NET"
  return 0
}

main() {
  [[ $# -gt 0 ]] || fail "usage: panel-stack.sh <command...>"
  docker network create "$NET" >/dev/null
  docker volume create "$VOL" >/dev/null
  docker run -d --name "$DB" --network "$NET" -e POSTGRES_USER="$USER" \
    -e POSTGRES_PASSWORD="$PASS" -e POSTGRES_DB="$NAME" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  apply_migrations
  docker run -d --name "$PANEL" --network "$NET" -p "127.0.0.1:$PORT:3000" \
    -e "DATABASE_URL=postgresql://$USER:$PASS@$DB:5432/$NAME" \
    -e "AUTH_SECRET=0000000000000000000000000000000000000000000000000000000000000000" \
    -e "RPC_SECRET=throwaway-rpc-secret" \
    -e "COOKIE_SECURE=false" \
    -e "NODE_ENV=production" "$PANEL_IMAGE" >/dev/null
  wait_for_panel
  "$@"
  cleanup
  trap - EXIT
  verify_removed
  echo "panel-stack: removed ($PANEL, $DB, $VOL, $NET all gone)"
}

main "$@"
