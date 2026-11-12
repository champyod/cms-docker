#!/usr/bin/env bash
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/config_spec.sh"

# The config spec gate.
#
# WHY this checks one file and its one projection instead of comparing two key lists: the spec is
# now the only place a key is declared, so the failure modes are internal to it (a duplicate, a
# typo'd swap class, a reader path that no longer exists) plus the comment it renders into
# config.toml.example. Checking spec-against-DBs-own-vocabulary is what makes those detectable.
#
# WHY every sort below runs under LC_ALL=C: the resulting sets are compared with comm, and
# collation is machine-dependent — a locale-ordered sort would report phantom differences.
EXAMPLE="${REPO_ROOT}/config.toml.example"
[ -f "$CONFIG_SPEC_FILE" ] || log_die "missing $CONFIG_SPEC_FILE" 1
[ -f "$EXAMPLE" ] || log_die "missing $EXAMPLE" 1

rc=0
fail() { printf '[FAIL] %s\n' "$*" >&2; rc=1; }

# 1. shape: twelve columns on every row, no blank cell in a column that drives behaviour.
bad_shape=$(config_spec_rows | awk -F'\037' '
  NF != 12 { print "columns=" NF " key=" $4; next }
  $1 == "" || $2 == "" || $3 == "" || $4 == "" || $5 == "" || $9 == "" || $10 == "" { print "empty cell: " $4 }
')
[ -z "$bad_shape" ] || fail "malformed spec rows: $(printf '%s' "$bad_shape" | tr '\n' ' ')"

# 2. one row per key.
dups=$(config_spec_rows | awk -F'\037' '{ print $3 "." $4 }' | LC_ALL=C sort | uniq -d)
[ -z "$dups" ] || fail "duplicate keys: $(printf '%s' "$dups" | tr '\n' ' ')"

# 3. closed vocabularies. An unknown swap class would read as "not hot" everywhere, so a typo has
#    to stop here instead of silently downgrading a key to recreate.
bad_vocab=$(config_spec_rows | awk -F'\037' '
  $1 !~ /^(network|database|admin-panel|contest|worker|tls-domain|security|schedules|tailscale|rpc)$/ { print "decision " $4 ": " $1 }
  $5 !~ /^(str|bool|num|port|secret|url|csv|enum:[a-zA-Z0-9.,_:-]+)$/ { print "type " $4 ": " $5 }
  $8 !~ /^(none|hex32|rand_pw|live_ip|docker_gid|mirror_public_ip)$/ { print "generator " $4 ": " $8 }
  $9 !~ /^(hot|recreate|render)$/ { print "swap " $4 ": " $9 }
  $7 == "" && $8 == "none" && $6 == "R" { print "required key with no default and no generator: " $4 }
  $6 != "" && $6 != "R" { print "required " $4 ": " $6 }
')
[ -z "$bad_vocab" ] || fail "bad vocabulary: $(printf '%s' "$bad_vocab" | tr '\n' ';')"

# 4. every reader/writer named is a file that exists ('none' = nothing consumes the key yet).
bad_path=$(config_spec_rows | awk -F'\037' '{ print $11 "\n" $12 }' | LC_ALL=C sort -u |
  while IFS= read -r f; do
    [ "$f" = "none" ] && continue
    [ -f "${REPO_ROOT}/${f}" ] || printf 'missing %s\n' "$f"
  done)
[ -z "$bad_path" ] || fail "spec names a file that does not exist: $(printf '%s' "$bad_path" | tr '\n' ' ')"

# 5. parity with config.toml.example, in both directions.
tmp_ex=$(mktemp); tmp_sp=$(mktemp)
trap 'rm -f "$tmp_ex" "$tmp_sp"' EXIT
awk '{
  line=$0; sub(/^[ \t]+/,"",line)
  if (line ~ /^\[[^]]+\]/) {sec=line; sub(/[#;].*/,"",sec); gsub(/^[ \t]+|[ \t\r]+$/,"",sec); cur=sec; next}
  if (line ~ /^[A-Z0-9_]+[ \t]*=/) {k=$1; gsub(/[^A-Z0-9_]/,"",k); if(cur!="") print cur"|"k}
}' "$EXAMPLE" | LC_ALL=C sort -u > "$tmp_ex"
config_spec_rows | awk -F'\037' '{ print "[" $3 "]|" $4 }' | LC_ALL=C sort -u > "$tmp_sp"

missing=$(LC_ALL=C comm -23 "$tmp_ex" "$tmp_sp" || true)
unknown=$(LC_ALL=C comm -13 "$tmp_ex" "$tmp_sp" || true)
if [ -n "$missing" ]; then
  fail "keys in config.toml.example with no spec row: $(printf '%s' "$missing" | tr '\n' ' ')"
fi
if [ -n "$unknown" ]; then
  fail "keys in the spec that config.toml.example does not declare: $(printf '%s' "$unknown" | tr '\n' ' ')"
fi

# 6. the example's per-key comment is a projection of the spec, so it cannot drift.
if ! bash "${SCRIPT_DIR}/__render_config_example.sh" --check >/dev/null 2>&1; then
  fail "config.toml.example comments drifted from the spec — run: bash scripts/__render_config_example.sh --write"
fi

# 7. the panel's typed view of the spec is generated from it, so a key added in one and not the
# other is what this catches — before a form offers a key no reader knows, or a writer accepts one
# the spec does not declare.
if ! bash "${SCRIPT_DIR}/__render_config_spec_ts.sh" --check >/dev/null 2>&1; then
  fail "admin-panel/src/lib/config-spec.generated.ts drifted from the spec — run: bash scripts/__render_config_spec_ts.sh --write"
fi

# 8. every declared type and swap class is one the validators know: an unknown type would read as
# "anything goes" in whichever validator forgot it, which is how a bad value reaches a row.
_declared_types="$(awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision" { print $5 }' "$CONFIG_SPEC_FILE" | sed 's/:.*//' | LC_ALL=C sort -u)"
_unknown_types=""
for _t in $_declared_types; do
  case " $CONFIG_SPEC_TYPES " in *" $_t "*) ;; *) _unknown_types="$_unknown_types $_t" ;; esac
done
[ -z "$_unknown_types" ] || fail "spec types no validator knows:$_unknown_types (add them to CONFIG_SPEC_TYPES in scripts/__lib/config_spec.sh)"

_declared_swaps="$(awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision" { print $9 }' "$CONFIG_SPEC_FILE" | LC_ALL=C sort -u)"
_bad_swaps=""
while IFS= read -r _s; do
  [ -z "$_s" ] && continue
  case "$_s" in hot|recreate|render) ;; *) _bad_swaps="$_bad_swaps $_s" ;; esac
done <<<"$_declared_swaps"
[ -z "$_bad_swaps" ] || fail "spec swap classes outside hot|recreate|render:$_bad_swaps"

if [ "$rc" -eq 0 ]; then
  log_info "spec OK: $(config_spec_count) keys · $(config_spec_decisions | wc -l | tr -d ' ') decisions · config.toml.example in sync · panel TS in sync"
fi
exit "$rc"
