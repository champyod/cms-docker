#!/usr/bin/env bash
# Clause 2 of the twin rule: the same call sequence must leave the database in the same state.
# Reads TWIN_PYTHON_ADDR / TWIN_RUST_ADDR from the rule, and psql access from TWIN_DB_CONTAINER
# (docker exec) or TWIN_DB_URL (a local psql). A database with no tables proves nothing and is refused.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly CAPTURES="$HERE/../rpc/captures"
readonly SERVICE="${1:-}"
readonly PYTHON_ADDR="${TWIN_PYTHON_ADDR:-}"
readonly RUST_ADDR="${TWIN_RUST_ADDR:-}"

fail() {
  echo "state: $1" >&2
  exit 1
}

psql_exec() {
  local sql=$1
  if [[ -n "${TWIN_DB_CONTAINER:-}" ]]; then
    docker exec -i "$TWIN_DB_CONTAINER" \
      psql -U "${TWIN_DB_USER:-cmsuser}" -d "${TWIN_DB_NAME:-cmsdb}" -tA -q -c "$sql"
    return
  fi
  psql "${TWIN_DB_URL:?set TWIN_DB_CONTAINER or TWIN_DB_URL}" -tA -q -c "$sql"
}

table_list() {
  psql_exec "select format('%I.%I', schemaname, relname) from pg_stat_user_tables order by 1"
}

# One line per table: its name and a hash of every row it holds.
fingerprint() {
  local tables sql table
  tables="$(table_list)"
  if [[ -z "$tables" ]]; then
    echo "NO_TABLES"
    return 0
  fi
  sql=""
  while IFS= read -r table; do
    sql+="SELECT '$table|' || coalesce(md5(string_agg(x::text, E'\\n' ORDER BY x::text)), 'empty') FROM $table x;"
    sql+=$'\n'
  done <<< "$tables"
  psql_exec "$sql" | sort
}

send_corpus() {
  local addr=$1
  local request_file reply
  local -i replies=0
  for request_file in "$CAPTURES/$SERVICE"/*.req; do
    exec 3<>"/dev/tcp/${addr%%:*}/${addr##*:}" || return 1
    cat "$request_file" >&3
    if IFS= read -r -d $'\n' -t 10 reply <&3 && [[ -n "$reply" ]]; then
      replies=$((replies + 1))
    fi
    exec 3>&- 3<&-
  done
  echo "$replies"
}

main() {
  if [[ -z "$SERVICE" ]]; then
    fail "no service named"
  fi
  if [[ -z "$PYTHON_ADDR" || -z "$RUST_ADDR" ]]; then
    fail "the twin addresses were not supplied by the rule"
  fi
  if [[ -z "${TWIN_DB_CONTAINER:-}" && -z "${TWIN_DB_URL:-}" ]]; then
    fail "no database configured (set TWIN_DB_CONTAINER or TWIN_DB_URL)"
  fi
  if [[ "$(table_list)" == "" ]]; then
    fail "the database holds no tables, so a match would prove nothing"
  fi
  local before_python after_python after_rust python_replies rust_replies
  before_python="$(fingerprint)"
  python_replies="$(send_corpus "$PYTHON_ADDR")"
  after_python="$(fingerprint)"
  rust_replies="$(send_corpus "$RUST_ADDR")"
  after_rust="$(fingerprint)"
  if [[ "$before_python" != "$after_python" ]]; then
    fail "the python side changed the database; this fixture cannot judge a writing service"
  fi
  if [[ "$after_python" != "$after_rust" ]]; then
    fail "the rust side left the database in a different state"
  fi
  echo "ok clause 2: the call sequence changed no row on either side ($(echo "$after_rust" | wc -l | tr -d ' ') tables, $python_replies + $rust_replies replies read)"
}

main "$@"
