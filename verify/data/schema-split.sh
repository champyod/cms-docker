#!/usr/bin/env bash
# R.3.4: turn the full schema dump into a Rust migration set that replays on an empty database.
# Two files are enough: the roles the policies name, then the schema itself.
# Three facts were measured, not guessed:
#   - the dump forward-references functions, so function bodies are not validated at creation;
#   - policies name roles, so the roles must exist first;
#   - grants and ownership belong to deployment provisioning, not to schema.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly FULL="$HERE/full-schema.sql"
readonly MIGRATIONS="$HERE/../../backend/crates/cms-migrate/migrations"
readonly ROLES="0000_roles.sql"
readonly SCHEMA="0001_core_schema.sql"

fail() {
  echo "schema-split: $1" >&2
  exit 2
}

role_names() {
  grep -oE "TO (cms_[a-z_]+)" "$FULL" | awk '{ print $2 }' | sort -u
}

main() {
  [[ -f "$FULL" ]] || fail "missing $FULL"
  [[ -d "$MIGRATIONS" ]] || fail "missing $MIGRATIONS"
  {
    printf '%s\n' "-- Roles the schema's policies name. Creation only: passwords belong to deployment."
    while IFS= read -r role; do
      [[ -n "$role" ]] || continue
      printf 'DO $$ BEGIN\n'
      printf '  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = %s) THEN\n' "'$role'"
      printf '    CREATE ROLE "%s" NOLOGIN;\n' "$role"
      printf '  END IF;\nEND $$;\n\n'
    done <<< "$(role_names)"
  } > "$MIGRATIONS/$ROLES"
  {
    printf '%s\n' "-- Today's schema as a baseline, taken from verify/data/full-schema.sql."
    printf '%s\n' "-- Function bodies are not validated here: the dump defines some functions after their callers."
    printf '%s\n' "SET check_function_bodies = off;"
    printf '%s\n' ""
    grep -vE '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)|^ALTER .* OWNER TO' "$FULL" |
      awk '
        function flush() {
          if (hdr != "" && hdr !~ /_prisma_migrations/) printf "%s", block
          hdr = ""
        }
        /^-- Name: / { flush(); hdr = $0; block = $0 "\n"; next }
        hdr != "" { block = block $0 "\n" }
        END { flush() }'
  } > "$MIGRATIONS/$SCHEMA"
  if ! grep -q "CREATE TABLE public.admins" "$MIGRATIONS/$SCHEMA"; then
    fail "$SCHEMA lost the admins table"
  fi
  if ! grep -q "CREATE DOMAIN public.codename" "$MIGRATIONS/$SCHEMA"; then
    fail "$SCHEMA lost the codename domain"
  fi
  printf 'schema-split: %s (%s roles), %s (%s tables, %s functions)\n' \
    "$ROLES" "$(grep -c 'CREATE ROLE' "$MIGRATIONS/$ROLES")" \
    "$SCHEMA" "$(grep -c 'CREATE TABLE' "$MIGRATIONS/$SCHEMA")" \
    "$(grep -c 'Type: FUNCTION' "$MIGRATIONS/$SCHEMA")"
}

main "$@"
