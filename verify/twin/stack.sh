#!/usr/bin/env bash
# R.4.0 proof, reproducible: build the database with the Rust migrations, run a Python service
# and the Rust twin against it, then apply the twin rule with the database-state clause.
# Everything is throwaway: own network, own volume, loopback ports, removed on exit.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly CORE_IMAGE="${CMS_CORE_IMAGE:-ghcr.io/champyod/cms-docker-core:major-admin-panel}"
readonly PANEL_IMAGE="${CMS_PANEL_IMAGE:-ghcr.io/champyod/cms-docker-admin-panel:major-admin-panel}"
readonly MIGRATOR="${MIGRATOR:-backend/target/debug/cms-migrate}"
readonly NET="cms-twin-net"
readonly VOL="cms-twin-db"
readonly DB="database"
readonly USER="cmsuser"
readonly PASS="cmspassword"
readonly NAME="cmsdb"
readonly PY_PORT=28500
readonly TWIN_SERVICE="${CMS_TWIN_SERVICE:-skeleton}"
case "$TWIN_SERVICE" in
  skeleton) TWIN_BIN="cms-svc"; TWIN_PORT=28501 ;;
  scoring-service) TWIN_BIN="cms-scoring"; TWIN_PORT=28502 ;;
  *) echo "stack: unknown service $TWIN_SERVICE" >&2; exit 2 ;;
esac
readonly TWIN_BIN TWIN_PORT
readonly TWIN_NAME="cms-twin-${TWIN_SERVICE}"
readonly CFG="${PI_SCRATCH_DIR:-/tmp}/twin-stack.toml"

cleanup() {
  docker rm -f "$DB" cms-log-service cms-scoring-service "$TWIN_NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -f "$CFG"
}
if [[ "${KEEP:-0}" == "1" ]]; then trap - EXIT; else trap cleanup EXIT; fi

fail() {
  echo "stack: $1" >&2
  exit 2
}

wait_for_db() {
  local tries=0
  while ! docker exec "$DB" psql -U "$USER" -d "$NAME" -tA -q -c "select 1" >/dev/null 2>&1; do
    tries=$((tries + 1))
    if [[ "$tries" -gt 30 ]]; then
      fail "database did not become ready"
    fi
    sleep 1
  done
}

wait_for_rpc() {
  local port=$1 tries=0 reply
  while true; do
    if exec 9<>"/dev/tcp/127.0.0.1/$port" 2>/dev/null; then
      cat "$ROOT/verify/rpc/captures/skeleton/echo_ok.req" >&9 2>/dev/null || true
      IFS= read -r -t 3 reply <&9 || true
      exec 9>&- 9<&- 2>/dev/null || true
      if [[ -n "$reply" ]]; then
        return 0
      fi
    fi
    tries=$((tries + 1))
    if [[ "$tries" -gt 30 ]]; then
      fail "port $port never answered an echo frame"
    fi
    sleep 1
  done
}

make_config() {
  local web
  web="$(openssl rand -hex 16)"
  awk '/^\[global\]/{print; print "log_dir = \"/tmp/cms-log\""; next} {print}' "$ROOT/config/cms.sample.toml" |
    awk '/^\[rpc\]/{print; print "secret = \"capture-secret-placeholder\""; next} {print}' |
    sed -e "s|url = \"postgresql+psycopg2://cmsuser:your_password_here@database:5432/cmsdb\"|url = \"postgresql+psycopg2://$USER:$PASS@$DB:5432/$NAME\"|" \
      -e "s|secret_key = \"8e045a51e4b102ea803c06f92841a1fb\"|secret_key = \"$web\"|" > "$CFG"
  chmod 0644 "$CFG"
}

start_db() {
  docker network create "$NET" >/dev/null 2>&1 || true
  docker volume create "$VOL" >/dev/null 2>&1 || true
  docker run -d --name "$DB" --network "$NET" -e POSTGRES_USER="$USER" -e POSTGRES_PASSWORD="$PASS" \
    -e POSTGRES_DB="$NAME" -p "127.0.0.1:25435:5432" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  DATABASE_URL="postgresql://$USER:$PASS@127.0.0.1:25435/$NAME?sslmode=disable" "$MIGRATOR"
}

start_python() {
  local name=$1 service=$2 port=$3
  docker run -d --name "$name" --network "$NET" -p "127.0.0.1:$port:$port" \
    -v "$CFG:/home/cmsuser/cms/etc/cms.toml" --entrypoint /bin/bash "$CORE_IMAGE" -lc \
    "sudo mkdir -p /tmp/cms-log/$service-0 && sudo chown -R cmsuser:cmsuser /tmp/cms-log && cms${service} 0" >/dev/null
  wait_for_rpc "$port"
}

start_twin() {
  docker run -d --name "$TWIN_NAME" --network "$NET" -p "127.0.0.1:$TWIN_PORT:$TWIN_PORT" \
    -v "$CFG:/home/cmsuser/cms/etc/cms.toml" -v "$(cd "$ROOT" && pwd)/backend/target:/target" \
    -e CMS_CONFIG=/home/cmsuser/cms/etc/cms.toml -e SERVICE_TYPE=ScoringService -e SERVICE_SHARD=0 \
    -e CMS_LISTEN="0.0.0.0:$TWIN_PORT" -e SERVICE_EXECUTORS=1 \
    --entrypoint "/target/debug/$TWIN_BIN" "$PANEL_IMAGE" >/dev/null
  wait_for_rpc "$TWIN_PORT"
}

main() {
  [[ -x "$ROOT/$MIGRATOR" ]] || fail "missing $ROOT/$MIGRATOR; build it with cargo build -p cms-migrate"
  make_config
  start_db
  start_python cms-log-service LogService 29000
  start_python cms-scoring-service ScoringService "$PY_PORT"
  start_twin
  ( cd "$ROOT" && TWIN_DB_CONTAINER="$DB" bash verify/twin.sh "$TWIN_SERVICE" "127.0.0.1:$PY_PORT" "127.0.0.1:$TWIN_PORT" )
}

main "$@"
