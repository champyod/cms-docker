#!/usr/bin/env bash
# scripts/__render_config_spec_ts.sh — render the spec into the panel's TypeScript module.
#
# WHY generated: the panel needs each key's declared type, swap class, default and one-line why in
# order to validate a write, say whether it is live, and label a form. config/config-spec.tsv already
# states those four facts once; a hand-written copy in TypeScript is the duplicate this epic exists
# to remove, and --check is how a commit that edits one without the other is refused.
#
# Usage: __render_config_spec_ts.sh [--check | --write]
#   --check  exit 1 and list the drifted keys (default)
#   --write  rewrite the file in place
set -eu
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/config_spec.sh"

TARGET="${REPO_ROOT}/admin-panel/src/lib/config-spec.generated.ts"

MODE=check
for arg in "$@"; do
  case "$arg" in
    --check) MODE=check ;;
    --write) MODE=write ;;
    *) log_die "unknown arg: $arg (use: --check | --write)" 2 ;;
  esac
done

render() {
  printf '%s\n' '// GENERATED FILE — do not edit. Regenerate with: bash scripts/__render_config_spec_ts.sh --write'
  printf '%s\n' '// Source: config/config-spec.tsv, where a key'"'"'s type, default, swap class and why are written once.'
  printf '%s\n' '// The parity gate (scripts/__check_spec_parity.sh) fails when this file and the spec disagree.'
  printf '%s\n' ''
  printf '%s\n' "export type ConfigSwapClass = 'hot' | 'recreate' | 'render';"
  printf '%s\n' ''
  printf '%s\n' 'export interface ConfigSpecRow {'
  printf '%s\n' '  readonly decision: string;'
  printf '%s\n' '  readonly section: string;'
  printf '%s\n' '  readonly key: string;'
  printf '%s\n' '  readonly type: string;'
  printf '%s\n' '  /** Empty when the spec names a generator instead of a literal default. */'
  printf '%s\n' '  readonly default: string;'
  printf '%s\n' '  /** rand_pw | hex32 | live_ip | docker_gid | none — a generator never has a literal default. */'
  printf '%s\n' '  readonly generator: string;'
  printf '%s\n' '  readonly swap: ConfigSwapClass;'
  printf '%s\n' '  readonly why: string;'
  printf '%s\n' '}'
  printf '%s\n' ''
  printf '%s\n' 'export const CONFIG_SPEC: readonly ConfigSpecRow[] = ['
  awk -F'\t' '
    # One TS object per spec row. The quotes are escaped here rather than trusted from the source:
    # a default may hold a JSON-looking string or a CSP value like '"'"'self'"'"'.
    NF == 12 && $1 !~ /^#/ && $1 != "decision" {
      for (i = 1; i <= 12; i++) {
        v = $i
        gsub(/\\/, "\\\\", v)
        gsub(/"/, "\\\"", v)
        f[i] = v
      }
      printf "  { decision: \"%s\", section: \"%s\", key: \"%s\", type: \"%s\", default: \"%s\", generator: \"%s\", swap: \"%s\", why: \"%s\" },\n", f[1], f[3], f[4], f[5], f[7], f[8], f[9], f[10]
    }
  ' "$CONFIG_SPEC_FILE"
  printf '%s\n' '];'
  printf '%s\n' ''
  printf '%s\n' '/** The declared row for a key, or undefined when the spec does not declare it. */'
  printf '%s\n' 'export function configSpecRow(section: string, key: string): ConfigSpecRow | undefined {'
  printf '%s\n' '  return CONFIG_SPEC.find((row) => row.section === section && row.key === key);'
  printf '%s\n' '}'
}

if [ "$MODE" = "write" ]; then
  mkdir -p "$(dirname "$TARGET")"
  render >"$TARGET"
  log_info "wrote ${TARGET#"$REPO_ROOT"/}"
  exit 0
fi

rendered="$(render)"
if [ ! -f "$TARGET" ]; then
  log_die "missing ${TARGET#"$REPO_ROOT"/} — run: bash scripts/__render_config_spec_ts.sh --write" 1
fi
if [ "$rendered" = "$(cat "$TARGET")" ]; then
  log_info "spec TS is in sync ($(config_spec_count) keys)"
  exit 0
fi
echo "spec TS drifted from config/config-spec.tsv:" >&2
diff <(printf '%s\n' "$rendered") "$TARGET" | head -20 >&2 || true
log_die "run: bash scripts/__render_config_spec_ts.sh --write" 1
