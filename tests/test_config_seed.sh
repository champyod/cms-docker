#!/usr/bin/env bash
# The database seed is the only path from config.toml into config_entries, and it runs on a host
# with a live database — so what it emits has to be right without a database here to try it on.
# These hold the SQL's shape: one statement per declared key, insert-only, quoted for psql.
set -uo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/cms-config-seed.XXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT

# A seed file with one ordinary value, one empty value, one value holding a quote and one holding a
# # after the quote — the three shapes the quoting rule has to survive.
cat > "$WORK/config.toml" <<'TOML'
[core]
COMPOSE_PROJECT_NAME = "cms-docker"
CMS_RANKING_URL = ""
CMS_SECRET_KEY = "it's-a#secret"
FUNNEL_FREE = "not-in-the-spec"

[db_default]
POSTGRES_PASSWORD = "pass'word"
TOML

sql="$(CMS_CONFIG_TOML="$WORK/config.toml" bash "$REPO_ROOT/scripts/__config_seed_db.sh" --print-sql 2>/dev/null)"

echo "the seed writes one INSERT per key the file declares"
inserts=$(printf '%s\n' "$sql" | grep -c '^INSERT INTO public.config_entries')
# Four, not five: FUNNEL_FREE is in the file but not in the spec, so the seed must not invent a row.
if [ "$inserts" -eq 4 ]; then ok "4 in-spec keys -> 4 INSERTs (the out-of-spec key is skipped)"; else no "4 in-spec keys -> 4 INSERTs (found $inserts)"; fi

echo "a key the file does not declare is left to the spec default"
if printf '%s\n' "$sql" | grep -q "'COMPOSE_PROJECT_NAME'" \
   && ! printf '%s\n' "$sql" | grep -q "'MAX_SUBMISSION_LENGTH'"; then
  ok "declared keys only"
else
  no "declared keys only"
fi
if printf '%s\n' "$sql" | grep -q "'FUNNEL_FREE'"; then
  no "a key outside the spec is not seeded"
else
  ok "a key outside the spec is not seeded"
fi

echo "the insert is idempotent and never overwrites a runtime value"
if [ "$(printf '%s\n' "$sql" | grep -c 'ON CONFLICT (section, key) DO NOTHING')" -eq "$inserts" ]; then
  ok "every INSERT carries ON CONFLICT DO NOTHING"
else
  no "every INSERT carries ON CONFLICT DO NOTHING"
fi
if printf '%s\n' "$sql" | grep -q 'DO UPDATE'; then no "no upsert path"; else ok "no upsert path"; fi

echo "the schema the INSERT names is the one in config_entries"
if printf '%s\n' "$sql" | grep -q 'INSERT INTO public.config_entries (id, section, key, value, value_type, swap_class, updated_by, updated_at, revision)'; then
  ok "column list matches the migration"
else
  no "column list matches the migration"
fi

echo "values are quoted so a quote cannot end the literal"
if printf '%s\n' "$sql" | grep -q "'it''s-a#secret'"; then ok "single quote doubled"; else no "single quote doubled"; fi
if printf '%s\n' "$sql" | grep -q "'pass''word'"; then ok "a password with a quote survives"; else no "a password with a quote survives"; fi

echo "an empty value is seeded as empty, not skipped"
if printf '%s\n' "$sql" | grep -q "'CMS_RANKING_URL', '', 'str'"; then ok "empty stays a value"; else no "empty stays a value"; fi

echo "the type and swap class come from the spec, not the file"
if printf '%s\n' "$sql" | grep -q "'POSTGRES_PASSWORD', 'pass''word', 'secret', 'recreate'"; then
  ok "POSTGRES_PASSWORD seeded as secret/recreate"
else
  no "POSTGRES_PASSWORD seeded as secret/recreate"
fi

echo "the transaction claims the migration identity"
if printf '%s\n' "$sql" | grep -q "SET LOCAL cms.actor = 'system:migration'" \
   && printf '%s\n' "$sql" | grep -q '^BEGIN;$' \
   && printf '%s\n' "$sql" | grep -q '^COMMIT;$'; then
  ok "BEGIN + actor + COMMIT"
else
  no "BEGIN + actor + COMMIT"
fi

echo "the statement count is reported, not guessed"
if CMS_CONFIG_TOML="$WORK/config.toml" bash "$REPO_ROOT/scripts/__config_seed_db.sh" --dry-run >"$WORK/dry.log" 2>&1; then
  ok "dry run exits 0 without a database"
else
  no "dry run exits 0 without a database"
fi

echo "a value that fails its declared type is refused before it can become a row"
cat > "$WORK/badport.toml" <<'TOML'
[admin]
ADMIN_PORT_EXTERNAL = "70000"
TOML
if CMS_CONFIG_TOML="$WORK/badport.toml" bash "$REPO_ROOT/scripts/__config_seed_db.sh" --print-sql >"$WORK/bad.log" 2>&1; then
  no "an out-of-range port is refused"
else
  if grep -q "ADMIN_PORT_EXTERNAL" "$WORK/bad.log" && grep -q "not a valid port" "$WORK/bad.log"; then
    ok "an out-of-range port is refused, naming the key"
  else
    no "the refusal names the key and the type"
  fi
  if grep -q '^INSERT' "$WORK/bad.log"; then no "no SQL is handed out for a refused file"; else ok "no SQL is handed out for a refused file"; fi
fi

echo "a missing seed file is refused with the command that writes one"
printf '[core]\nCOMPOSE_PROJECT_NAME = "x"\n' > "$WORK/other.toml"
if CMS_CONFIG_TOML="$WORK/nope.toml" bash "$REPO_ROOT/scripts/__config_seed_db.sh" --print-sql >"$WORK/miss.log" 2>&1; then
  no "a missing seed file is refused"
else
  if grep -q "run './cms setup'" "$WORK/miss.log"; then ok "a missing seed file is refused"; else no "refusal names the way out"; fi
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
