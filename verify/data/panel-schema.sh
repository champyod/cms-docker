#!/usr/bin/env bash
# R.3.4: produce the reference dump of today's FULL schema — Python tables, then the panel's
# 73 Prisma migrations — so the panel half can be diffed out and owned by Rust too.
# The role bootstrap runs from the host because it drives `docker exec cms-database`.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly PANEL_IMAGE="${CMS_PANEL_IMAGE:-ghcr.io/champyod/cms-docker-admin-panel:major-admin-panel}"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"
readonly OUT="$HERE/full-schema.sql"
readonly NET="cms-full-net"
readonly VOL="cms-full-db"
readonly DB="cms-database"
readonly USER="cmsuser"
readonly PASS="cmspassword"
readonly NAME="cmsdb"

cfg=""
env_file=""
cleanup() {
  rm -f "$cfg" "$env_file" "$ROOT/.env"
  docker rm -f "$DB" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "panel-schema: $1" >&2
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

make_config() {
  local secret
  secret="$(openssl rand -hex 16)"
  cfg="$(mktemp)"
  chmod 0644 "$cfg"
  sed -e "s|url = \"postgresql+psycopg2://cmsuser:your_password_here@database:5432/cmsdb\"|url = \"postgresql+psycopg2://$USER:$PASS@$DB:5432/$NAME\"|" \
    -e "s|secret_key = \"8e045a51e4b102ea803c06f92841a1fb\"|secret_key = \"$secret\"|" \
    "$ROOT/config/cms.sample.toml" > "$cfg"
}

make_env() {
  env_file="$ROOT/.env"
  {
    printf 'POSTGRES_USER=%s\nPOSTGRES_PASSWORD=%s\nPOSTGRES_DB=%s\nPOSTGRES_PORT=5432\n' "$USER" "$PASS" "$NAME"
    printf 'ADMIN_LOGIN_PASSWORD=%s\nADMIN_READ_PASSWORD=%s\nADMIN_SECURITY_PASSWORD=%s\nPOSTGRES_BACKUP_PASSWORD=%s\n' \
      "$(openssl rand -hex 8)" "$(openssl rand -hex 8)" "$(openssl rand -hex 8)" "$(openssl rand -hex 8)"
  } > "$env_file"
  chmod 600 "$env_file"
}

dump_schema() {
  docker exec "$DB" pg_dump -U "$USER" -d "$NAME" --schema-only --no-owner --no-privileges |
    sed '/^--$/d; /^SET /d; /^SELECT pg_catalog.set_config/d; /^\\restrict/d; /^\\unrestrict/d'
}

count_tables() {
  docker exec "$DB" psql -U "$USER" -d "$NAME" -tA -c \
    "select count(*) from information_schema.tables where table_schema = 'public'"
}

main() {
  make_config
  make_env
  docker network create "$NET" >/dev/null 2>&1 || true
  docker volume create "$VOL" >/dev/null 2>&1 || true
  docker run -d --name "$DB" --network "$NET" -e POSTGRES_USER="$USER" -e POSTGRES_PASSWORD="$PASS" \
    -e POSTGRES_DB="$NAME" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  docker run --rm --network "$NET" -v "$cfg:/home/cmsuser/cms/etc/cms.toml" \
    --entrypoint cmsInitDB "$CORE_IMAGE" >/dev/null
  local python_tables
  python_tables="$(count_tables)"
  ( cd "$ROOT" && POSTGRES_USER="$USER" POSTGRES_PASSWORD="$PASS" POSTGRES_DB="$NAME" POSTGRES_PORT=5432 \
      bash scripts/__apply_sql.sh --bootstrap-roles >/dev/null )
  local url="postgresql://$USER:$PASS@$DB:5432/$NAME"
  docker run --rm --network "$NET" -e DATABASE_URL="$url" \
    --entrypoint /app/node_modules/.bin/prisma "$PANEL_IMAGE" \
    migrate resolve --applied 20260910000000_baseline_marker --schema=/app/prisma/schema.prisma >/dev/null
  # WHY: cmsInitDB creates username_policy and username_policy_scope even though its table is
  # Prisma-owned, and migration 20261010000000 creates the same enum, so deploy dies with E42710.
  # The two types are unused once that table is excluded, so they are dropped before deploy.
  docker exec "$DB" psql -U "$USER" -d "$NAME" -q -c \
    "DROP TYPE IF EXISTS username_policy_scope; DROP TYPE IF EXISTS username_policy;"
  docker run --rm --network "$NET" -e DATABASE_URL="$url" \
    --entrypoint /app/node_modules/.bin/prisma "$PANEL_IMAGE" \
    migrate deploy --schema=/app/prisma/schema.prisma >/dev/null
  local all_tables
  all_tables="$(count_tables)"
  dump_schema > "$OUT"
  printf 'panel-schema: %s (%s tables after the Python init, %s after the panel migrations)\n' \
    "$OUT" "$python_tables" "$all_tables"
  if [[ "$all_tables" -le "$python_tables" ]]; then
    fail "the panel migrations added no table"
  fi
  if [[ "$all_tables" -ne 64 ]]; then
    fail "the census counts 64 base tables, this database has $all_tables"
  fi
}

main "$@"
