#!/usr/bin/env bash
# R.9.1 deletion gate. For every candidate in the ledger, re-run the proof of the node that replaced
# it and require that the proof really ran: a filtered test command exits 0 when nothing matches, so
# a green verdict needs the declared number of passed tests, not just a zero exit status. A file that
# is gone must have a green proof in this same run. Nothing here deletes anything: it only refuses a
# deletion that cannot be justified at the moment it is attempted.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly DEFAULT_LEDGER="$HERE/ledger.toml"
LEDGER="$DEFAULT_LEDGER"
if [[ "${1:-}" == "--ledger" ]]; then
  LEDGER="${2:-}"
fi
[[ -f "$LEDGER" ]] || { echo "retire: missing ledger $LEDGER" >&2; exit 2; }

# Emits one line per row: path, node, state, proof, min passed tests.
rows() {
  awk '
    function flush() {
      if (path != "") printf "%s\t%s\t%s\t%s\t%s\n", path, node, state, proof, (min == "" ? "1" : min)
      path=""; node=""; state=""; proof=""; min=""
    }
    /^\[\[candidate\]\]/ { flush(); next }
    /^path = /  { path=$0;  sub(/^path = "/, "", path);  sub(/"$/, "", path) }
    /^node = /  { node=$0;  sub(/^node = "/, "", node);  sub(/"$/, "", node) }
    /^state = / { state=$0; sub(/^state = "/, "", state); sub(/"$/, "", state) }
    /^proof = / { proof=$0; sub(/^proof = "/, "", proof); sub(/"$/, "", proof) }
    /^min = /   { min=$0;   sub(/^min = /, "", min) }
    END { flush() }
  ' "$LEDGER"
}

reason() {
  printf '%s\n' "$1" | tail -3 | tr '\n' ' '
}

passed_tests() {
  local output=$1
  local count=""
  count="$(printf '%s\n' "$output" | sed -nE 's/^test result: ok\. ([0-9]+) passed.*/\1/p' | tail -1)"
  printf '%s' "${count:-0}"
}

main() {
  rows | {
    local total=0 deleted=0 pending=0 blocked=0
    local path node state proof min present proof_state output passed
    while IFS=$'\t' read -r path node state proof min; do
      [[ -n "$path" ]] || continue
      total=$((total + 1))
      present=0
      [[ -e "$ROOT/$path" ]] && present=1
      if [[ "$state" == "deleted" && "$present" -eq 1 ]]; then
        echo "FAIL $path ($node): the ledger says deleted, but the file is still present"
        blocked=$((blocked + 1))
        continue
      fi
      if [[ "$state" != "deleted" && "$present" -eq 0 ]]; then
        echo "FAIL $path ($node): the file is gone but the ledger still lists it as $state"
        blocked=$((blocked + 1))
        continue
      fi
      proof_state="green"
      if ! output="$(cd "$ROOT" && bash -c "$proof" 2>&1)"; then
        proof_state="red"
      fi
      passed="$(passed_tests "$output")"
      if [[ "$passed" -lt "$min" ]]; then
        proof_state="vacuous"
      fi
      case "$proof_state" in
        red)
          echo "FAIL $path ($node): replacement proof is red: $(reason "$output")"
          blocked=$((blocked + 1))
          ;;
        vacuous)
          echo "FAIL $path ($node): replacement proof ran $passed of $min required tests: $(reason "$output")"
          blocked=$((blocked + 1))
          ;;
        *)
          if [[ "$present" -eq 0 ]]; then
            echo "ok   $path ($node): deleted, replacement proof green ($passed tests)"
            deleted=$((deleted + 1))
          else
            echo "PENDING $path ($node): still present, replacement proof green ($passed tests)"
            pending=$((pending + 1))
          fi
          ;;
      esac
    done
    printf 'retire: %s candidates, %s deleted, %s pending, %s blocked\n' "$total" "$deleted" "$pending" "$blocked"
    [[ "$blocked" -eq 0 ]]
  }
}

main
