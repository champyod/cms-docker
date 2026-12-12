#!/usr/bin/env bash
# R.3.4: split the dumped Python schema into the ordered Rust migration set.
# 0001 keeps the objects the panel needs first (codename + admins); 0002 carries the rest.
# Generated, never hand-edited, so a schema change cannot be lost in a manual copy.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly SUNK="$HERE/python-schema.sql"
readonly MIGRATIONS="$HERE/../../backend/crates/cms-migrate/migrations"
readonly FIRST="0001_core_admins.sql"
readonly REST="0002_python_tables.sql"

fail() {
  echo "schema-split: $1" >&2
  exit 2
}

# A pg_dump schema file is a sequence of blocks, each introduced by "-- Name: <object>; Type: ...".
# The first block for an object carries its statement; later ALTERs are separate blocks.
emit_first() {
  awk '
    /^-- Name: codename; Type: DOMAIN/ { keep = 1 }
    /^-- Name: admins/ { keep = 1 }
    /^-- Name: / && $0 !~ /codename/ && $0 !~ /admins/ { keep = 0 }
    keep && substr($0, 1, 1) != "\\"' "$SUNK"
}

emit_rest() {
  awk '
    /^-- Name: / && $0 ~ /codename/ { keep = 0; next }
    /^-- Name: / && $0 ~ /admins/ { keep = 0; next }
    /^-- Name: / { keep = 1 }
    keep && substr($0, 1, 1) != "\\"' "$SUNK"
}

main() {
  [[ -f "$SUNK" ]] || fail "missing $SUNK"
  [[ -d "$MIGRATIONS" ]] || fail "missing $MIGRATIONS"
  emit_first > "$MIGRATIONS/$FIRST"
  if ! grep -q "CREATE DOMAIN public.codename" "$MIGRATIONS/$FIRST"; then
    fail "$FIRST lost the codename domain"
  fi
  if ! grep -q "CREATE TABLE public.admins" "$MIGRATIONS/$FIRST"; then
    fail "$FIRST lost the admins table"
  fi
  emit_rest > "$MIGRATIONS/$REST"
  printf 'schema-split: %s (%s tables), %s (%s tables)\n' \
    "$FIRST" "$(grep -c 'CREATE TABLE' "$MIGRATIONS/$FIRST")" \
    "$REST" "$(grep -c 'CREATE TABLE' "$MIGRATIONS/$REST")"
}

main "$@"
