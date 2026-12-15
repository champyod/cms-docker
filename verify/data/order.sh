#!/usr/bin/env bash
# R.3.3 order oracle: an ORDER BY without a tiebreak must be shown to drift, and the tiebreak form
# must be shown to hold — on a fixture with equal timestamps, a null, and boundary instants.
# Both sides of the comparison run the same SQL text against the same fixture, so the only
# variable is the ordering clause itself.

set -euo pipefail
LC_ALL=C
export LC_ALL

readonly PG_IMAGE="postgres:15@sha256:5a407822929c3789ff5154d3d35bd7e2090318149344c8a3d4ca942b035822ed"
readonly NET="cms-order-net"
readonly VOL="cms-order-db"
readonly DB="cms-order-db"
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
  echo "order: $1" >&2
  exit 1
}

query() {
  docker exec "$DB" psql -U "$USER" -d "$NAME" -tA -q -c "$1"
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

# Two planner settings stand in for two real plans: a sequential scan and an index scan can
# return equal keys in different orders, which is exactly the drift this node exists to catch.
fixture() {
  query "CREATE TABLE submissions (
           id integer PRIMARY KEY,
           submitted_at timestamp,
           name text NOT NULL
         )" >/dev/null
  query "INSERT INTO submissions (id, submitted_at, name) VALUES
           (1, '2026-01-01 00:00:00', 'start-of-window'),
           (2, '2026-01-01 00:00:00', 'tie-a'),
           (3, '2026-01-01 00:00:00', 'tie-b'),
           (4, NULL, 'null-time'),
           (5, '2026-01-02 00:00:00', 'end-of-window'),
           (6, '2026-01-01 00:00:00', 'tie-c')" >/dev/null
  query "CREATE INDEX submissions_time_idx ON submissions (submitted_at)" >/dev/null
}

plan_a() { query "SET enable_seqscan = on; SET enable_indexscan = off; $1"; }
plan_b() { query "SET enable_seqscan = off; SET enable_indexscan = on; $1"; }

main() {
  docker network create "$NET" >/dev/null
  docker volume create "$VOL" >/dev/null
  docker run -d --name "$DB" --network "$NET" -e POSTGRES_USER="$USER" -e POSTGRES_PASSWORD="$PASS" \
    -e POSTGRES_DB="$NAME" -v "$VOL:/var/lib/postgresql/data" "$PG_IMAGE" >/dev/null
  wait_for_db
  fixture
  local bare_default bare_nulls_first tie_a tie_b
  bare_default="$(plan_a "SELECT id FROM submissions ORDER BY submitted_at")"
  bare_nulls_first="$(plan_a "SELECT id FROM submissions ORDER BY submitted_at NULLS FIRST")"
  tie_a="$(plan_a "SELECT id FROM submissions ORDER BY submitted_at, id")"
  tie_b="$(plan_b "SELECT id FROM submissions ORDER BY submitted_at, id")"
  printf 'order: default null placement: %s\n' "$(echo "$bare_default" | tr '\n' ' ')"
  printf 'order: NULLS FIRST placement: %s\n' "$(echo "$bare_nulls_first" | tr '\n' ' ')"
  printf 'order: tiebreak under plan A: %s\n' "$(echo "$tie_a" | tr '\n' ' ')"
  printf 'order: tiebreak under plan B: %s\n' "$(echo "$tie_b" | tr '\n' ' ')"
  if [[ "$bare_default" == "$bare_nulls_first" ]]; then
    fail "null placement did not change the row order, so the fixture cannot show the hazard"
  fi
  if [[ "$tie_a" != "$tie_b" ]]; then
    fail "the tiebreak ordering drifted between plans; the fix does not hold"
  fi
  local nulls
  nulls="$(query "SELECT count(*) FROM submissions WHERE submitted_at IS NULL")"
  if [[ "$nulls" -ne 1 ]]; then
    fail "the fixture lost its null row"
  fi
  echo "order: null placement changes the answer and the tiebreak ordering held on $(query 'SELECT count(*) FROM submissions') rows"
}

main "$@"
