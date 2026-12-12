#!/usr/bin/env bash
# R.3.4 exit slice: the Rust migration set creates the schema the panel's DDL needs, and the
# proof records that Prisma migrate deploy then refuses (P3005), so Rust must own all DDL.

set -euo pipefail
LC_ALL=C
export LC_ALL

readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly PANEL_IMAGE="${CMS_PANEL_IMAGE:-ghcr.io/champyod/cms-docker-admin-panel:major-admin-panel}"
readonly MIGRATOR="${MIGRATOR:-backend/target/debug/cms-migrate}"
readonly PORT="${CMS_MIG_PORT:-25432}"
readonly NET="cms-rmig-net"
readonly VOL="cms-rmig-db"
readonly DB="cms-rmig-db"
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
  echo "rust-migrate: $1" >&2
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
  [[ -x "$MIGRATOR" ]] || fail "missing $MIGRATOR; build it with cargo build -p cms-migrate"
  docker network create "$NET" >/dev/null
  docker volume create "$VOL" >/dev/null
  docker run -d --name "$DB" --network "$NET" -p "127.0.0.1:$PORT:5432" -e POSTGRES_USER="$USER" \
    -e POSTGRES_PASSWORD="$PASS" -e POSTGRES_DB="$NAME" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  local tries=0
  until DATABASE_URL="postgresql://$USER:$PASS@127.0.0.1:$PORT/$NAME?sslmode=disable" "$MIGRATOR"; do
    tries=$((tries + 1))
    if [[ "$tries" -gt 10 ]]; then
      fail "the migrator could not run against 127.0.0.1:$PORT"
    fi
    sleep 1
  done
  if [[ "$(query "select to_regclass('public.admins') is not null")" != "t" ]]; then
    fail "the Rust set did not create admins"
  fi
  if [[ "$(query "select count(*) from pg_type where typname = 'codename'")" == "0" ]]; then
    fail "the Rust set did not create the codename domain"
  fi
  local url_net="postgresql://$USER:$PASS@$DB:5432/$NAME"
  local prisma_output
  prisma_output="$(docker run --rm --network "$NET" -e DATABASE_URL="$url_net" \
    --entrypoint /app/node_modules/.bin/prisma "$PANEL_IMAGE" migrate deploy 2>&1 || true)"
  if [[ "$prisma_output" != *"P3005"* ]]; then
    printf '%s\n' "$prisma_output" | head -5
    fail "Prisma did not refuse the Rust-created schema; the ownership split is not proven"
  fi
  printf 'rust-migrate: Rust schema applied (%s tables), Prisma refused it with P3005 as required\n' \
    "$(query "select count(*) from information_schema.tables where table_schema = 'public'")"
}

main "$@"
