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
readonly DB_PORT="${CMS_PANEL_DB_PORT:-28993}"
readonly VOL="cms-web-db"
readonly DB="cms-web-db"
readonly PANEL="cms-web-panel"
readonly USER="cmsuser"
readonly PASS="cmspassword"
readonly NAME="cmsdb"
readonly AUTH_SECRET="0000000000000000000000000000000000000000000000000000000000000000"
export BASE="http://127.0.0.1:$PORT"
export AUTH_SECRET
# WHY published: the Rust relay runs on the host, outside this network, and reads the same schema.
export DATABASE_URL="postgresql://$USER:$PASS@127.0.0.1:$DB_PORT/$NAME"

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

# WHY the rows: an authenticated capture needs a session that passes the permission check, and the
# check reads group membership from the database rather than from the admin row's legacy columns.
seed_access() {
  local keys key module verb sql
  keys="$(grep -rhoE "verifyApiPermission\('[^']+'\)" "$ROOT/admin-panel/src/app/api" |
    sed -E "s/verifyApiPermission\('(.*)'\)/\1/" | sort -u)"
  sql="$(mktemp)"
  {
    printf "INSERT INTO admins (name, username, authentication, enabled) VALUES ('Probe','probe','unused',true);\n"
    printf "INSERT INTO groups (name, description, is_seeded) VALUES ('root','access probe',true);\n"
    while IFS= read -r key; do
      [[ -n "$key" ]] || continue
      module="${key%%:*}"
      verb="${key#*:}"
      printf "INSERT INTO permissions (key, module, verb) VALUES ('%s','%s','%s');\n" "$key" "$module" "$verb"
      printf "INSERT INTO group_permissions (group_id, permission_id) SELECT g.id, p.id FROM groups g, permissions p WHERE g.name='root' AND p.key='%s';\n" "$key"
    done <<< "$keys"
    printf "INSERT INTO admin_groups (admin_id, group_id) SELECT a.id, g.id FROM admins a, groups g WHERE a.username='probe' AND g.name='root';\n"
  } > "$sql"
  docker exec -i "$DB" psql -U "$USER" -d "$NAME" -v ON_ERROR_STOP=1 -q < "$sql" ||
    fail "the access probe rows did not insert"
  rm -f "$sql"
}

# Optional domain rows: a capture of a positive answer needs the row the request names. Named by the
# caller, so the seeded stack stays exactly what each capture needs.
seed_domain_rows() {
  local file="${CMS_SEED_SQL:-}"
  [[ -n "$file" ]] || return 0
  [[ -r "$file" ]] || fail "CMS_SEED_SQL names no readable file: $file"
  docker exec -i "$DB" psql -U "$USER" -d "$NAME" -v ON_ERROR_STOP=1 -q < "$file" ||
    fail "$(basename "$file") did not seed"
}

b64url() {
  openssl base64 -A | tr '+/' '-_' | tr -d '='
}

# Mints the cookie the panel itself would set: HS256 over the same claims and the stack's secret.
session_token() {
  local admin_id now exp iso header payload signing
  admin_id="$(docker exec "$DB" psql -U "$USER" -d "$NAME" -tAc "select id from admins where username='probe'")"
  [[ -n "$admin_id" ]] || fail "the probe admin row is missing"
  now="$(date +%s)"
  exp=$((now + 7200))
  iso="$(date -u -d "@$exp" '+%Y-%m-%dT%H:%M:%S.000Z')"
  header='{"alg":"HS256","typ":"JWT"}'
  payload="$(printf '{"userId":"%s","username":"probe","expiresAt":"%s","iat":%s,"exp":%s}' \
    "$admin_id" "$iso" "$now" "$exp")"
  signing="$(printf '%s' "$header" | b64url).$(printf '%s' "$payload" | b64url)"
  printf '%s.%s\n' "$signing" \
    "$(printf '%s' "$signing" | openssl dgst -sha256 -hmac "$AUTH_SECRET" -binary | b64url)"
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
  docker run -d --name "$DB" --network "$NET" -p "127.0.0.1:$DB_PORT:5432" \
    -e POSTGRES_USER="$USER" -e POSTGRES_PASSWORD="$PASS" -e POSTGRES_DB="$NAME" \
    -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  apply_migrations
  seed_access
  seed_domain_rows
  docker run -d --name "$PANEL" --network "$NET" -p "127.0.0.1:$PORT:3000" \
    -e "DATABASE_URL=postgresql://$USER:$PASS@$DB:5432/$NAME" \
    -e "AUTH_SECRET=$AUTH_SECRET" \
    -e "RPC_SECRET=throwaway-rpc-secret" \
    -e "COOKIE_SECURE=false" \
    -e "NODE_ENV=production" "$PANEL_IMAGE" >/dev/null
  wait_for_panel
  SESSION_TOKEN="$(session_token)"
  export SESSION_TOKEN
  "$@"
  cleanup
  trap - EXIT
  verify_removed
  echo "panel-stack: removed ($PANEL, $DB, $VOL, $NET all gone)"
}

main "$@"
