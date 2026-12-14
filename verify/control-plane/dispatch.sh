#!/usr/bin/env bash
# R.7.4 dispatch inventory: what the TUI catalog binds each dispatch key to — a script, a make target,
# or something else. It is the attribution the CLI's advertised verbs lean on, and it is read from the
# catalog rather than guessed from the bash entry point.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly OUT="$HERE/dispatch.tsv"
readonly CATALOG="$ROOT/tools/cms-tui/src/core/catalog"
readonly TABLE="$CATALOG/table.rs"
readonly CONSTS="$CATALOG/mod.rs"
readonly DISPATCH="$ROOT/tools/cms-tui/src/core/dispatch.rs"

fail() {
  echo "dispatch: $1" >&2
  exit 2
}

# Constants: SCRIPT_X = "__x.sh" in the catalog, MAKE_X in the same tree. The value is the file or
# target the key actually reaches, which is what the row reports.
constants() {
  cat "$CONSTS" "$TABLE" "$DISPATCH" 2>/dev/null |
    awk 'match($0, /(SCRIPT|MAKE)_[A-Z0-9_]+: &str = "[^"]+"/) {
      s = substr($0, RSTART, RLENGTH)
      split(s, part, ": ")
      value = part[2]
      sub(/^&str = "/, "", value)
      sub(/"$/, "", value)
      print part[1] "\t" value
    }' | sort -u
}

collect() {
  printf 'key\ttarget\tvalue\tabout\n'
  local consts
  consts="$(mktemp)"
  constants >"$consts"
  awk -v consts="$consts" '
    BEGIN { while ((getline line < consts) > 0) { split(line, f, "\t"); value[f[1]] = f[2] } }
    /key: DispatchKey::/ {
      key = $0
      sub(/.*DispatchKey::/, "", key)
      sub(/,.*/, "", key)
    }
    /target: DispatchTarget::/ {
      kind = $0
      sub(/.*DispatchTarget::/, "", kind)
      sub(/\(.*/, "", kind)
      name = $0
      sub(/.*\(/, "", name)
      sub(/\).*/, "", name)
      resolved = (name in value) ? value[name] : name
      target = tolower(kind) "." resolved
    }
    /about: "/ {
      about = $0
      sub(/.*about: "/, "", about)
      sub(/".*/, "", about)
    }
    /^    },/ && key != "" {
      print key "\t" target "\t" about
      key = ""
      target = ""
      about = ""
    }
  ' "$TABLE"
  rm -f "$consts"
}

main() {
  local generated rows
  generated="$(mktemp)"
  collect >"$generated"
  rows="$(awk 'NR > 1' "$generated" | wc -l | tr -d ' ')"
  [[ "$rows" -gt 0 ]] || fail "no dispatch entries found in $TABLE"

  if [[ "${1:-}" == "--check" ]]; then
    if ! diff -u "$OUT" "$generated" >/dev/null; then
      echo "dispatch: $OUT is stale; regenerate it" >&2
      diff -u "$OUT" "$generated" >&2 || true
      rm -f "$generated"
      exit 2
    fi
    echo "dispatch: $OUT matches the catalog ($rows entries)"
    rm -f "$generated"
    return
  fi

  mv "$generated" "$OUT"
  printf 'dispatch: %s entries in %s; %s reach a script\n' "$rows" "$OUT" \
    "$(awk -F'\t' '$2 ~ /^script\./' "$OUT" | wc -l | tr -d ' ')"
}

main "$@"
