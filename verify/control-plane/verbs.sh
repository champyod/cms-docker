#!/usr/bin/env bash
# R.7.4 verb inventory: every command the CLI advertises, its arguments and its description. This is
# the row set a Rust CLI has to answer; what each verb does is a later step, and the census already
# says which scripts exist behind it.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/verbs.tsv"
readonly CLI="$ROOT/cms"

fail() {
  echo "verbs: $1" >&2
  exit 2
}

# The advertised list sits in the heredoc cmd_usage prints: a verb line is two spaces, the verb, then
# either arguments or a run of spaces and the description. Continuation lines are not rows.
collect() {
  printf 'verb\targs\tdescription\n'
  awk '
    /^Commands:/ { listing = 1; next }
    listing && /^Options:/ { exit }
    listing && /^  [a-z][a-z0-9:-]* / {
      line = $0
      sub(/^  /, "", line)
      match(line, /^[a-z][a-z0-9:-]*/)
      verb = substr(line, 1, RLENGTH)
      rest = substr(line, RLENGTH + 1)
      if (match(rest, /[[:space:]]{2,}/)) {
        args = substr(rest, 1, RSTART - 1)
        description = substr(rest, RSTART + RLENGTH)
      } else {
        args = rest
        description = ""
      }
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", args)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", description)
      print verb "\t" args "\t" description
    }
  ' "$CLI"
}

main() {
  local generated rows
  generated="$(mktemp)"
  collect >"$generated"
  rows="$(awk 'NR > 1' "$generated" | wc -l | tr -d ' ')"
  [[ "$rows" -gt 0 ]] || fail "no verbs found in $CLI"

  if [[ "${1:-}" == "--check" ]]; then
    if ! diff -u "$OUT" "$generated" >/dev/null; then
      echo "verbs: $OUT is stale; regenerate it" >&2
      diff -u "$OUT" "$generated" >&2 || true
      rm -f "$generated"
      exit 2
    fi
    echo "verbs: $OUT matches cms ($rows verbs)"
    rm -f "$generated"
    return
  fi

  mv "$generated" "$OUT"
  printf 'verbs: %s verbs in %s\n' "$rows" "$OUT"
}

main "$@"
