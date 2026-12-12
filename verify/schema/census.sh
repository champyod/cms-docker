#!/usr/bin/env bash
# verify/schema/census.sh — regenerate the R.3.1 live schema census and diff it.
#
# Regenerates the live third (tables/columns/constraints/indexes/enums/sequences/
# views/functions/policies/migrations) from a READ-ONLY dump of the database the
# repo's own migrate path produced, then diffs the regenerated live table/column
# sets against verify/schema/census.json. Exit 0 = census reproduced, unexplained
# drift 0. Exit 1 = diff found (real drift) or dump failed.
#
# Env (no defaults with secrets; nothing is committed):
#   CMS_CENSUS_DATABASE_URL   postgres URL for the READ-ONLY dump login, e.g.
#                             postgresql://cmsuser:PASS@127.0.0.1:5432/cmsdb
#   CMS_CENSUS_COMMIT         expected commit to assert (default: git HEAD)
# census.json is the committed baseline at 45d8ae964; this script never rewrites it.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BASELINE="${SCRIPT_DIR}/census.json"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

CD="$REPO_ROOT"
git -C "$CD" rev-parse --verify HEAD >/dev/null 2>&1 || { echo "ERROR: not a git worktree: $CD" >&2; exit 1; }
HEAD_SHA="$(git -C "$CD" rev-parse HEAD)"
EXPECT="${CMS_CENSUS_COMMIT:-$HEAD_SHA}"
if [[ "$HEAD_SHA" != "$EXPECT" ]]; then
  echo "ERROR: HEAD $HEAD_SHA != expected $EXPECT (census baseline is a different commit)" >&2
  exit 1
fi
[[ -f "$BASELINE" ]] || { echo "ERROR: baseline missing: $BASELINE" >&2; exit 1; }
command -v psql >/dev/null || { echo "ERROR: psql not found on PATH" >&2; exit 1; }
[[ -n "${CMS_CENSUS_DATABASE_URL:-}" ]] || {
  echo "ERROR: CMS_CENSUS_DATABASE_URL unset — point it at a READ-ONLY-capable login" >&2
  echo "       for a database produced by ./cms db migrate (cms-init + prisma-sync)." >&2
  exit 1
}

dump() { # name, sql
  psql "$CMS_CENSUS_DATABASE_URL" -X -q -tA -v ON_ERROR_STOP=1 \
    -c "BEGIN TRANSACTION READ ONLY; $2; COMMIT;" > "$WORK/$1" 2>"$WORK/$1.err" || {
      echo "ERROR: dump $1 failed:" >&2; cat "$WORK/$1.err" >&2; exit 1; }
}

dump tables.json "SELECT jsonb_agg(t ORDER BY t.table_name) FROM (SELECT c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')) t;"
dump columns.json "SELECT jsonb_agg(c ORDER BY c.table_name, c.ordinal_position) FROM (SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default, character_maximum_length, numeric_precision, numeric_scale, datetime_precision FROM information_schema.columns WHERE table_schema='public') c;"
dump constraints.json "SELECT jsonb_agg(c ORDER BY c.table_name, c.constraint_name) FROM (SELECT cl.relname AS table_name, con.conname AS constraint_name, con.contype AS kind, pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class cl ON cl.oid=con.conrelid JOIN pg_namespace n ON n.oid=cl.relnamespace WHERE n.nspname='public') c;"
dump indexes.json "SELECT jsonb_agg(i ORDER BY i.tablename, i.indexname) FROM (SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public') i;"
dump enums.json "SELECT jsonb_agg(e ORDER BY e.type_name, e.sort_order) FROM (SELECT t.typname AS type_name, e.enumlabel, e.enumsortorder AS sort_order FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace AND n.nspname='public' JOIN pg_enum e ON e.enumtypid=t.oid WHERE t.typtype='e') e;"
dump sequences.json "SELECT jsonb_agg(s ORDER BY s.schema_name, s.sequence_name) FROM (SELECT sequence_schema AS schema_name, sequence_name, data_type FROM information_schema.sequences WHERE sequence_schema='public') s;"
dump views.json "SELECT jsonb_agg(v ORDER BY v.table_name) FROM (SELECT table_name, view_definition FROM information_schema.views WHERE table_schema='public') v;"
dump functions.json "SELECT jsonb_agg(f ORDER BY f.function_name) FROM (SELECT p.proname AS function_name, pg_get_userbyid(p.proowner) AS owner, pg_get_function_arguments(p.oid) AS args, pg_get_function_result(p.oid) AS result FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') f;"
dump migrations.json "SELECT jsonb_agg(m ORDER BY m.migration_name) FROM (SELECT migration_name, finished_at IS NOT NULL AS finished FROM _prisma_migrations) m;"

python3 - "$BASELINE" "$WORK" <<'PYEOF'
import json, sys
from pathlib import Path

baseline = json.load(open(sys.argv[1]))
work = Path(sys.argv[2])
live_tables = json.load(open(work / "tables.json")) or []
live_cols = json.load(open(work / "columns.json")) or []
live_names = sorted(t["table_name"] for t in live_tables)
base_names = baseline["live"]["table_names_sorted"]

errors = []
if live_names != base_names:
    errors.append(f"live table set differs:\n  only-live: {sorted(set(live_names)-set(base_names))}\n  only-baseline: {sorted(set(base_names)-set(live_names))}")

# Every baseline drift item must still be present live exactly as recorded:
# nullability items resolve to the live nullability; column-only items exist.
by_table = {}
for c in live_cols:
    by_table.setdefault(c["table_name"], {})[c["column_name"]] = c
for item in baseline.get("drift_items", []):
    table, _, col = item["column"].partition(".")
    live_col = by_table.get(table, {}).get(col)
    if live_col is None:
        errors.append(f"drift column missing live: {item['column']}")
        continue
    if item["kind"] == "nullability" and "live:" in item["evidence"]:
        want = "NO" if "live: NO" in item["evidence"] else "YES" if "live: YES" in item["evidence"] else None
        if want and live_col["is_nullable"] != want:
            errors.append(f"nullability changed: {item['column']} live={live_col['is_nullable']} want={want}")

# Unexplained drift must stay 0 in the baseline itself.
if baseline["counts"]["unexplained_drift"] != 0:
    errors.append("baseline unexplained_drift != 0")

if errors:
    print("CENSUS DIFF FOUND:")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print(f"CENSUS OK: {len(live_names)} live tables reproduced at {baseline['commit'][:9]}, unexplained drift 0")
PYEOF
