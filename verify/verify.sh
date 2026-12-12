#!/usr/bin/env bash
# Proof-layer verbs for the Rust migration. ./cms verify routes here; each verb sets its own exit code.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly GEN="$HERE/spec/gen.sh"
readonly SPEC="$HERE/spec/rust-migration.toml"

TEMP_FILE=""

cleanup() {
  if [[ -n "$TEMP_FILE" ]]; then
    rm -f "$TEMP_FILE"
  fi
}

usage() {
  cat <<'USAGE'
cms verify <verb>

Verbs:
  spec          print the spec generated from this tree now
  spec-write    regenerate verify/spec/rust-migration.toml in place
  spec-fresh    regenerate to a temp file and diff against the committed spec
USAGE
}

check_spec_fresh() {
  local diff_status=0
  TEMP_FILE="$(mktemp)"
  bash "$GEN" > "$TEMP_FILE"
  diff -u "$SPEC" "$TEMP_FILE" || diff_status=$?
  if [[ $diff_status -eq 0 ]]; then
    echo "spec-fresh: the committed spec matches the tree"
    return 0
  fi
  echo "spec-fresh: the committed spec is stale; run ./cms verify spec-write" >&2
  return 1
}

write_spec() {
  TEMP_FILE="$(mktemp)"
  bash "$GEN" > "$TEMP_FILE"
  mv "$TEMP_FILE" "$SPEC"
  TEMP_FILE=""
  echo "spec-write: regenerated $SPEC"
}

main() {
  trap cleanup EXIT
  case "${1:-}" in
    spec) bash "$GEN" ;;
    spec-write) write_spec ;;
    spec-fresh) check_spec_fresh ;;
    ""|-h|--help|help) usage ;;
    *)
      echo "verify: unknown verb '$1'" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
