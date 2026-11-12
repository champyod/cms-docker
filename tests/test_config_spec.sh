#!/usr/bin/env bash
# The config spec is the one place a key is declared: the wizard walks it, the parity gate checks
# it, and config.toml.example's per-key comment is rendered from it. These tests hold that shape.
set -uo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
SPEC="${REPO_ROOT}/config/config-spec.tsv"
CHECK="${REPO_ROOT}/scripts/__check_spec_parity.sh"
# shellcheck source=/dev/null
source "${REPO_ROOT}/scripts/__lib/config_spec.sh"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/cms-config-spec.XXXXXX")"
trap 'rm -rf -- "$TMP"' EXIT

echo "the spec has one complete row per key"
rows=$(awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision"' "$SPEC" | wc -l | tr -d ' ')
if [ "$rows" -eq 274 ]; then ok "274 key rows"; else no "274 key rows (found $rows)"; fi

blank=$(awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision" && ($1 == "" || $3 == "" || $4 == "" || $5 == "" || $9 == "" || $10 == "")' "$SPEC" | wc -l | tr -d ' ')
if [ "$blank" -eq 0 ]; then ok "no behaviour-carrying column is blank"; else no "$blank rows with a blank column"; fi

echo "the decisions are the ones the fresh setup walk offers"
expected="network database admin-panel contest worker tls-domain security schedules tailscale rpc"
got=$(config_spec_decisions | tr '\n' ' ' | sed 's/ $//')
if [ "$got" = "$expected" ]; then ok "decisions in walk order"; else no "decisions in walk order (found: $got)"; fi

echo "every swap class is one the writer can enforce"
bad=$(awk -F'\t' 'NF == 12 && $1 !~ /^#/ && $1 != "decision" && $9 !~ /^(hot|recreate|render)$/' "$SPEC" | wc -l | tr -d ' ')
if [ "$bad" -eq 0 ]; then ok "hot | recreate | render only"; else no "$bad rows with an unknown swap class"; fi

echo "at least one key of each swap class exists (the enforcement has something to refuse)"
for cls in hot recreate render; do
  n=$(awk -F'\t' -v c="$cls" 'NF == 12 && $1 !~ /^#/ && $1 != "decision" && $9 == c' "$SPEC" | wc -l | tr -d ' ')
  if [ "$n" -gt 0 ]; then ok "$cls keys: $n"; else no "$cls keys: $n"; fi
done

echo "the parity gate passes on the real spec"
if bash "$CHECK" >/dev/null 2>&1; then ok "the gate is green"; else no "the gate is green"; fi

echo "the parity gate refuses a duplicated key"
cp "$SPEC" "$TMP/spec.tsv"
printf 'network\tCore & Network\tcore\tCOMPOSE_PROJECT_NAME\tstr\t\tx\tnone\thot\tdesc\tnone\tnone\n' >> "$TMP/spec.tsv"
if CONFIG_SPEC_FILE="$TMP/spec.tsv" bash "$CHECK" >"$TMP/dup.log" 2>&1; then
  no "a duplicated key fails the gate"
else
  if grep -q "duplicate keys: core.COMPOSE_PROJECT_NAME" "$TMP/dup.log"; then
    ok "a duplicated key fails the gate"
  else
    no "a duplicated key fails the gate (wrong message: $(tr '\n' ' ' < "$TMP/dup.log"))"
  fi
fi

echo "the parity gate refuses an unknown swap class"
awk -F'\t' 'BEGIN { OFS = "\t" } $4 == "INNER_IP" && $1 != "decision" { $1 = "naywork" } { print }' "$SPEC" > "$TMP/spec2.tsv"
if CONFIG_SPEC_FILE="$TMP/spec2.tsv" bash "$CHECK" >"$TMP/swap.log" 2>&1; then
  no "an unknown decision fails the gate"
else
  if grep -q "bad vocabulary: decision INNER_IP" "$TMP/swap.log"; then
    ok "an unknown decision fails the gate"
  else
    no "an unknown decision fails the gate (wrong message: $(tr '\n' ' ' < "$TMP/swap.log"))"
  fi
fi

echo "the example's comments are the spec's, not a second copy"
if bash "${REPO_ROOT}/scripts/__render_config_example.sh" --check >/dev/null 2>&1; then
  ok "config.toml.example matches the rendered spec"
else
  no "config.toml.example matches the rendered spec"
fi

echo "the wizard reads the spec rather than keeping its own key list"
if grep -q "load_var_specs" "${REPO_ROOT}/scripts/__update_engine.sh" \
   && ! grep -q '"Core & Network|\[core\]|' "${REPO_ROOT}/scripts/__update_engine.sh"; then
  ok "no key literal survives in the update engine"
else
  no "no key literal survives in the update engine"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
