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
readonly CLI="${CMS_CLI:-$ROOT/cms}"

fail() {
  echo "verbs: $1" >&2
  exit 2
}

# The advertised list sits in the heredoc cmd_usage prints, between "Commands:" and "Examples:".
# A verb line is two spaces, a verb, then its arguments and description separated by a run of
# spaces; a deeper indent is the rest of the previous description. Lines outside that block belong
# to other heredocs, so they are not verbs.
collect() {
  printf 'verb\targs\tdescription\n'
  awk '
    function emit() {
      if (verb == "") return
      gsub(/[[:space:]]+/, " ", desc)
      sub(/^ /, "", desc)
      sub(/ $/, "", desc)
      print verb "\t" args "\t" desc
      verb = ""
      args = ""
      desc = ""
    }
    /^Commands:/ { listing = 1; next }
    listing && /^[A-Za-z]+:/ { listing = 0; next }
    !listing || /^[[:space:]]*$/ { next }
    /^  [a-z][a-z0-9:_-]*([[:space:]]|$)/ {
      emit()
      line = $0
      sub(/^  /, "", line)
      match(line, /^[a-z][a-z0-9:_-]*/)
      verb = substr(line, 1, RLENGTH)
      rest = substr(line, RLENGTH + 1)
      if (match(rest, /[[:space:]]{2,}/)) {
        args = substr(rest, 1, RSTART - 1)
        desc = substr(rest, RSTART + RLENGTH)
      } else {
        args = rest
        desc = ""
      }
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", args)
      next
    }
    {
      cont = $0
      sub(/^[[:space:]]+/, "", cont)
      desc = (desc == "" ? cont : desc " " cont)
    }
    END { emit() }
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
