#!/usr/bin/env bash
# R.3.4 prerequisite: the panel's 73 Prisma migrations must apply to an empty database.
# Runs on a throwaway database only, tears everything down on exit, and reports what landed.

set -euo pipefail
LC_ALL=C
export LC_ALL

readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly PANEL_IMAGE="${CMS_PANEL_IMAGE:-ghcr.io/champyod/cms-docker-admin-panel:major-admin-panel}"
readonly NET="cms-mig-net"
readonly VOL="cms-mig-db"
readonly DB="cms-mig-db"
readonly USER="cmsuser"
readonly PASS="cmspassword"
readonly NAME="cmsdb"

cleanup() {
  docker rm -f "$DB" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "migrate: $1" >&2
  exit 2
}

wait_for_db() {
  local tries=0
  while ! docker exec "$DB" pg_isready -U "$USER" -d "$NAME" >/dev/null 2>&1; do
    tries=$((tries + 1))
    if [[ "$tries" -gt 30 ]]; then
      fail "database did not become ready"
    fi
    sleep 1
  done
}

query() {
  docker exec "$DB" psql -U "$USER" -d "$NAME" -tA -q -c "$1"
}

main() {
  docker network create "$NET" >/dev/null
  docker volume create "$VOL" >/dev/null
  docker run -d --name "$DB" --network "$NET" -e POSTGRES_USER="$USER" -e POSTGRES_PASSWORD="$PASS" \
    -e POSTGRES_DB="$NAME" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  local url="postgresql://$USER:$PASS@$DB:5432/$NAME"
  if [[ "$(query "select to_regclass('public.admins') is not null")" != "t" ]]; then
    fail "the panel migrations cannot run on an empty database: the first panel migration creates audit_log with a foreign key to admins, which the Python schema creates. Run the Python init first (make cms-init), then prisma-sync."
  fi
  local applied tables
  docker run --rm --network "$NET" -e DATABASE_URL="$url" \
    --entrypoint /app/node_modules/.bin/prisma "$PANEL_IMAGE" migrate deploy
  applied="$(query "select count(*) from _prisma_migrations where finished_at is not null")"
  tables="$(query "select count(*) from information_schema.tables where table_schema = 'public'")"
  printf 'migrate: %s migrations applied, %s tables in public\n' "$applied" "$tables"
  if [[ "$applied" -lt 73 ]]; then
    fail "only $applied of 73 migrations applied"
  fi
}

main "$@"
