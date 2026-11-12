#!/usr/bin/env bash
# scripts/__config_seed_db.sh — copy config.toml into config_entries, the runtime store.
#
# WHAT this is: the one path from the seed file into the database. On a fresh install it fills the
# table from the config.toml the setup walk just wrote; on an existing host it backfills the keys
# the table does not hold yet. It is insert-only, so running it again never reverts a value an
# operator changed in the panel — that is the panel writer's job, and it is audited.
#
# WHY config.toml is only a seed: config.toml is what a first run and an advanced operator edit, but
# the table is what the runtime reads (within a 5-second TTL, no restart). A key lives in exactly
# one place, and for every key in config/config-spec.tsv that place is the row this script writes.
# The file keeps its other job — the render input the shell scripts still read at bring-up.
#
# Usage: __config_seed_db.sh [--dry-run] [--print-sql]
#   --dry-run    print what would be inserted; touch nothing
#   --print-sql  print the SQL instead of applying it
#
# Exit codes: 0 = seeded (or dry run printed), 1 = refused or failed.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/config_spec.sh"

TOML_FILE="${CMS_CONFIG_TOML:-config.toml}"
ENV_FILE=".env"
DB_CONTAINER="${CMS_DB_CONTAINER:-cms-database}"

DRY_RUN=0
PRINT_SQL=0
for arg in "$@"; do
  case "$arg" in
    --dry-run)   DRY_RUN=1 ;;
    --print-sql) PRINT_SQL=1 ;;
    -h|--help)   sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) log_die "unknown option: $arg (use: --dry-run | --print-sql)" 2 ;;
  esac
done

[ -f "$TOML_FILE" ] || log_die "$TOML_FILE not found — run './cms setup' (or 'make env') first: the seed is the file that run wrote." 1

# One .env value, verbatim (the sync quotes values that carry whitespace).
read_env_value() {
  local key="$1" raw
  raw="$(awk -F= -v k="$key" '$1==k { v=$0; sub(/^[^=]*=/, "", v); print v; exit }' "$ENV_FILE" 2>/dev/null | tr -d '\r' || true)"
  env_unquote "$raw"
}

DB_USER="${POSTGRES_USER:-}"; DB_PASS="${POSTGRES_PASSWORD:-}"; DB_NAME="${POSTGRES_DB:-}"
if [ -f "$ENV_FILE" ]; then
  [ -z "$DB_USER" ] && DB_USER="$(read_env_value POSTGRES_USER)"
  [ -z "$DB_PASS" ] && DB_PASS="$(read_env_value POSTGRES_PASSWORD)"
  [ -z "$DB_NAME" ] && DB_NAME="$(read_env_value POSTGRES_DB)"
fi
DB_USER="${DB_USER:-cmsuser}"
DB_NAME="${DB_NAME:-cmsdb}"

# One SQL string literal. Doubling the quote is the whole rule: psql is fed the file on stdin, so
# there is no shell round trip after this point and nothing else to escape.
sql_literal() {
  local v="$1"
  v="${v//$'\r'/ }"
  v="${v//$'\n'/ }"
  printf "'%s'" "${v//\'/\'\'}"
}

# The rows: every spec key the seed file actually declares. A key the file omits is left absent on
# purpose — the reader then answers from the spec default, and seeding an invented value would make
# "never configured" indistinguishable from "configured to the default".
build_sql() {
  local row decision group section key type required default generator swap why reader writer value
  local declared=0 skipped=0
  printf 'BEGIN;\n'
  printf "SET LOCAL cms.actor = 'system:migration';\n"
  while IFS= read -r row; do
    IFS=$'\037' read -r decision group section key type required default generator swap why reader writer <<<"$row"
    # toml_scalar cannot tell "absent" from "empty", so presence is its own test: an empty string is
    # a real setting (CMS_RANKING_URL="") and must be seeded as one.
    if ! config_toml_declares "$TOML_FILE" "$section" "$key"; then
      skipped=$((skipped + 1))
      continue
    fi
    value="$(toml_scalar "$TOML_FILE" "$section" "$key")"
    printf "INSERT INTO public.config_entries (id, section, key, value, value_type, swap_class, updated_by, updated_at, revision)\n"
    printf "  VALUES ('ce_' || replace(gen_random_uuid()::text, '-', ''), %s, %s, %s, %s, %s, 'system:migration', now(), 1)\n" \
      "$(sql_literal "$section")" "$(sql_literal "$key")" "$(sql_literal "$value")" \
      "$(sql_literal "$type")" "$(sql_literal "$swap")"
    printf "  ON CONFLICT (section, key) DO NOTHING;\n"
    declared=$((declared + 1))
  done < <(config_spec_rows)
  printf 'COMMIT;\n'
  printf '%s %s\n' "$declared" "$skipped" >&2
  return 0
}

# Every declared value must satisfy its spec type before it can become a row. WHY here and not only
# in the wizard: the wizard is a prompt, not a gate — an operator can carry a config.toml from
# another host or hand-edit one, and the row is what the runtime reads from then on. The check runs
# in every mode, so `--print-sql` cannot hand out SQL the script itself would refuse.
validate_declared_values() {
  local row section key type value bad=0
  while IFS= read -r row; do
    IFS=$'\037' read -r _ _ section key type _ _ _ _ _ _ _ <<<"$row"
    config_toml_declares "$TOML_FILE" "$section" "$key" || continue
    value="$(toml_scalar "$TOML_FILE" "$section" "$key")"
    if ! config_spec_validate "$type" "$value"; then
      log_warn "refusing to seed [$section] $key = '$value' — not a valid $type"
      bad=1
    fi
  done < <(config_spec_rows)
  return "$bad"
}

validate_declared_values \
  || log_die "the seed file has values that fail their declared type (above); fix config.toml or re-run './cms setup' — nothing was written." 1

if [ "$PRINT_SQL" -eq 1 ]; then
  build_sql 2>/dev/null
  exit 0
fi

if [ "$DRY_RUN" -eq 1 ]; then
  counts="$(build_sql 2>&1 >/dev/null)"
  log_info "dry run: would insert ${counts%% *} keys from ${TOML_FILE} (${counts##* } not declared in it, left to the spec default)"
  exit 0
fi

[ -f "$ENV_FILE" ] || log_die "$ENV_FILE not found — run './cms config sync' first so the database credentials exist." 1
[ -n "$DB_PASS" ] || log_die "POSTGRES_PASSWORD is empty or missing in $ENV_FILE" 1
docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$DB_CONTAINER" \
  || log_die "database container '$DB_CONTAINER' is not running — start it with 'make core' first." 1

has_table="$(docker_exec_db "$DB_PASS" "PGOPTIONS=${DB_ACTOR_SYSTEM_MIGRATION}" -i "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tA -v ON_ERROR_STOP=1 \
  -c "SELECT to_regclass('public.config_entries') IS NOT NULL;" 2>/dev/null || true)"
[ "$has_table" = "t" ] \
  || log_die "the '$DB_NAME' database has no config_entries table — run 'make prisma-sync' first (the migration creates it)." 1

sql_file="$(mktemp)"
trap 'rm -f "$sql_file"' EXIT
build_sql >"$sql_file" 2>/dev/null

before="$(docker_exec_db "$DB_PASS" "PGOPTIONS=${DB_ACTOR_SYSTEM_MIGRATION}" -i "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tA -v ON_ERROR_STOP=1 \
  -c "SELECT count(*) FROM public.config_entries;" 2>/dev/null || echo 0)"

docker_exec_db "$DB_PASS" "PGOPTIONS=${DB_ACTOR_SYSTEM_MIGRATION}" -i "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tA -v ON_ERROR_STOP=1 < "$sql_file" >/dev/null \
  || log_die "seeding config_entries failed — the SQL is in ${sql_file} (kept for inspection)" 1

after="$(docker_exec_db "$DB_PASS" "PGOPTIONS=${DB_ACTOR_SYSTEM_MIGRATION}" -i "$DB_CONTAINER" \
  psql -U "$DB_USER" -d "$DB_NAME" -tA -v ON_ERROR_STOP=1 \
  -c "SELECT count(*) FROM public.config_entries;" 2>/dev/null || echo 0)"

log_info "config_entries: ${before} rows before, ${after} after — $((after - before)) inserted, the rest already present"
log_info "a key the seed file does not declare is left absent, so the reader answers from the spec default"
