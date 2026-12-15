#!/usr/bin/env bash
# R.7.4 routing inventory: where each advertised verb is answered today — the bash shim before the
# TUI dispatch, the TUI catalog itself, or nowhere. The bash half is read from the shim's own guards
# and the TUI half is asked of the binary `./cms` would exec here, so neither side is inferred from
# a list that may have drifted.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/routes.tsv"
readonly VERBS="$HERE/verbs.tsv"
readonly CLI="${CMS_CLI:-$ROOT/cms}"
readonly TUI="${CMS_TUI_BIN:-$ROOT/.tools/cms-tui/cms-tui-linux-x86_64}"

fail() {
  echo "routes: $1" >&2
  exit 2
}

# The shim answers a verb before the TUI sees it when it guards on `"$1" == "verb"`.
shim_verbs() {
  grep -oE '"[$]1" == "[a-z][a-z0-9-]*"' "$CLI" |
    sed -E 's/.*"([a-z][a-z0-9-]*)"$/\1/' | sort -u
}

# --needs-sudo is the shim's own acceptance probe: it parses the verb and exits without running
# anything, so a command that would perform work is never executed to find out whether it exists.
tui_accepts() {
  local output
  output="$("$TUI" --needs-sudo "$1" 2>&1 || true)"
  case "$output" in
    *"unrecognized subcommand"* | *"unexpected argument"*) return 1 ;;
  esac
  return 0
}

collect() {
  printf 'verb\tshim\ttui\treachable\n'
  [[ -x "$TUI" ]] || fail "missing TUI binary at $TUI; set CMS_TUI_BIN"
  local shim verb shim_state tui_state reachable
  shim="$(shim_verbs)"
  while IFS= read -r verb; do
    if grep -qx -- "$verb" <<<"$shim"; then shim_state="yes"; else shim_state="no"; fi
    if tui_accepts "$verb"; then tui_state="yes"; else tui_state="no"; fi
    if [[ "$shim_state" == "yes" || "$tui_state" == "yes" ]]; then reachable="yes"; else reachable="no"; fi
    printf '%s\t%s\t%s\t%s\n' "$verb" "$shim_state" "$tui_state" "$reachable"
  done < <(awk 'NR > 1 { print $1 }' "$VERBS" | sort -u)
}

main() {
  local generated rows gaps
  generated="$(mktemp)"
  collect >"$generated"
  rows="$(awk 'NR > 1' "$generated" | wc -l | tr -d ' ')"
  gaps="$(awk 'NR > 1 && $4 == "no"' "$generated" | wc -l | tr -d ' ')"
  [[ "$rows" -gt 0 ]] || fail "no verbs to compare"

  if [[ "${1:-}" == "--check" ]]; then
    if ! diff -u "$OUT" "$generated" >/dev/null; then
      echo "routes: $OUT is stale; regenerate it" >&2
      diff -u "$OUT" "$generated" >&2 || true
      rm -f "$generated"
      exit 2
    fi
    echo "routes: $OUT matches cms and the TUI binary ($rows verbs, $gaps unreachable)"
    rm -f "$generated"
    return
  fi

  mv "$generated" "$OUT"
  printf 'routes: %s verbs, %s unreachable\n' "$rows" "$gaps"
}

main "$@"
