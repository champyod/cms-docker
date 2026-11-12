#!/usr/bin/env bash
# scripts/__render_config_example.sh — rewrite config.toml.example's per-key comments from the spec.
#
# WHY the example is rendered and not edited: config/config-spec.tsv is the one place a key's type
# and its one-line why are written. The tracked example is what a human reads, so its `# type; why`
# suffix is a projection of those two columns — regenerating it is what keeps the two from saying
# different things, and --check is how CI notices when they do.
#
# Usage: __render_config_example.sh [--check | --write]
#   --check  exit 1 and list every drifted key (default)
#   --write  rewrite the file in place
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/config_spec.sh"

EXAMPLE="${REPO_ROOT}/config.toml.example"
[ -f "$EXAMPLE" ] || log_die "missing $EXAMPLE" 1

MODE=check
for arg in "$@"; do
  case "$arg" in
    --check) MODE=check ;;
    --write) MODE=write ;;
    *) log_die "unknown arg: $arg (use: --check | --write)" 2 ;;
  esac
done

render() {
  awk -F'\t' '
    # The spec row for a (section, key) pair: type and why, joined the way the file writes them.
    FNR == NR {
      if (NF == 12 && $1 !~ /^#/ && $1 != "decision") want[$3 SUBSEP $4] = $5 "; " $10
      next
    }
    {
      line = $0
      trimmed = line
      sub(/^[ \t]+/, "", trimmed)
      if (trimmed ~ /^\[[a-z_]+\][ \t]*$/) { sec = trimmed; gsub(/^\[|\][ \t]*$/, "", sec); print line; next }
      if (trimmed ~ /^[A-Z_][A-Z0-9_]*[ \t]*=/) {
        key = trimmed
        sub(/[ \t]*=.*/, "", key)
        if ((sec SUBSEP key) in want) {
          idx = index(line, "#")
          head = (idx > 0) ? substr(line, 1, idx - 1) : line
          sub(/[ \t]+$/, "", head)
          pad = " "
          if (idx > 0) { gap = substr(line, length(head) + 1, idx - 1 - length(head)); if (gap != "") pad = gap }
          print head pad "# " want[sec SUBSEP key]
          next
        }
      }
      print line
    }
  ' "$CONFIG_SPEC_FILE" "$EXAMPLE"
}

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
render > "$tmp"

if [ "$MODE" = write ]; then
  cp "$tmp" "$EXAMPLE"
  log_info "config.toml.example comments rendered from config/config-spec.tsv"
  exit 0
fi

if diff -u "$EXAMPLE" "$tmp" > "$tmp.diff" 2>&1; then
  log_info "config.toml.example matches the spec ($(config_spec_count) keys)"
  exit 0
fi
printf '[FAIL] config.toml.example has drifted from config/config-spec.tsv:\n' >&2
sed -n '1,120p' "$tmp.diff" | sed 's/^/  /' >&2
printf '  regenerate: bash scripts/__render_config_example.sh --write\n' >&2
exit 1
