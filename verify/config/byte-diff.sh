#!/usr/bin/env bash
# R.7.2 proof: the Rust writer renders the same bytes the captured answers hold — every artifact the
# capture carries is compared, so an artifact that is not yet ported fails here instead of being
# announced as unported by a string that nobody checks.
#
# One artifact cannot be compared byte for byte: the reference appends the keys of the active database
# profile to the core block of .env in bash associative-array order, so their position differs between
# bash builds. That position is not an answer — the values are — so a byte difference is admitted only
# when every moved line is a key listed in order-hash.txt, and the two files must then be identical once
# each block is sorted. A key that moves and is not listed fails.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
ROOT="$(cd "$HERE/../.." && pwd)"
readonly ROOT
readonly CAPTURES="$HERE/captures"
readonly CASES="$HERE/cases"
readonly BACKEND="$ROOT/backend"
readonly HASH_ORDER="$HERE/order-hash.txt"

fail() {
  echo "config byte-diff: $1" >&2
  exit 2
}

build_writer() {
  ( cd "$BACKEND" && cargo build --quiet -p cms-config --bin cms-config-sync ) ||
    fail "cannot build the Rust config writer"
}

canonical() {
  awk -v OFS='\t' '/^### \[/ { section = $0; next } /^#/ || /^[[:space:]]*$/ { next } { print section, $0 }' "$1" |
    LC_ALL=C sort -k1,1 -k2,2 |
    awk -F '\t' '{ if ($1 != previous) { print $1; previous = $1 } print $2 }'
}

# Ordinal comparison, not a diff of the lines: a reordering leaves most lines unchanged, so a line
# diff names only the few that fell outside a hunk and would let an unlisted key move silently.
moved_keys() {
  local first second
  first="$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$1" | cut -d= -f1 | awk '{ print NR "\t" $0 }')"
  second="$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$2" | cut -d= -f1 | awk '{ print NR "\t" $0 }')"
  diff <(printf '%s\n' "$first") <(printf '%s\n' "$second") | sed -n '/^[<>] /p' | sed -E 's/^[<>][[:space:]]+[0-9]+[[:space:]]+//' | sort -u
}

compare_env() {
  local expected="$1" actual="$2" name="$3" label="$4" key
  if diff -q "$expected" "$actual" >/dev/null; then
    printf 'config byte-diff: %s %s equal byte for byte\n' "$name" "$label"
    return 0
  fi
  local report
  report="$(mktemp)"
  if ! diff -u <(canonical "$expected") <(canonical "$actual") >"$report"; then
    echo "config byte-diff: $name differs in $label beyond key order" >&2
    head -40 "$report" >&2
    rm -f "$report"
    return 1
  fi
  rm -f "$report"
  while IFS= read -r key; do
    [[ -z "$key" ]] && continue
    grep -qx -- "$key" "$HASH_ORDER" ||
      fail "$name: $label moves $key, which is not a key the reference orders by its own hash order"
  done < <(moved_keys "$expected" "$actual")
  printf 'config byte-diff: %s %s equal once block order is set aside\n' "$name" "$label"
}

compare_file() {
  local expected="$1" actual="$2" name="$3" label="$4"
  if [[ ! -e "$actual" ]]; then
    echo "config byte-diff: $name produced no $label" >&2
    return 1
  fi
  local report
  report="$(mktemp)"
  if ! diff -u "$expected" "$actual" >"$report"; then
    echo "config byte-diff: $name differs in $label" >&2
    head -40 "$report" >&2
    rm -f "$report"
    return 1
  fi
  rm -f "$report"
  printf 'config byte-diff: %s %s equal byte for byte\n' "$name" "$label"
}

compare_tree() {
  local expected="$1" actual="$2" name="$3" label="$4"
  if [[ ! -d "$actual" ]]; then
    echo "config byte-diff: $name produced no $label" >&2
    return 1
  fi
  local report
  report="$(mktemp)"
  if ! diff -r "$expected" "$actual" >"$report"; then
    echo "config byte-diff: $name differs in $label" >&2
    head -40 "$report" >&2
    rm -f "$report"
    return 1
  fi
  rm -f "$report"
  printf 'config byte-diff: %s %s equal byte for byte (%s files)\n' "$name" "$label" \
    "$(find "$actual" -type f | wc -l | tr -d ' ')"
}

check_case() {
  local name="$1" tree="$2" status=0
  rm -rf "$tree"
  mkdir -p "$tree"
  git -C "$ROOT" archive --format=tar HEAD | tar -x -C "$tree"
  cp "$CASES/$name/config.toml" "$tree/config.toml"
  for seed in "$CASES/$name"/env.*; do
    [[ -e "$seed" ]] || continue
    cp "$seed" "$tree/.${seed##*/}"
  done
  mkdir -p "$tree/.verify-bin" "$tree/.stub"
  cp "$HERE/stub/openssl" "$tree/.verify-bin/openssl"
  chmod +x "$tree/.verify-bin/openssl"
  (
    set -a
    # shellcheck source=/dev/null
    . "$CASES/$name/run.env"
    set +a
    PATH="$tree/.verify-bin:$PATH" CMS_STUB_DIR="$tree/.stub" \
      "$BACKEND/target/debug/cms-config-sync" --root "$tree"
  ) >"$tree/.writer.log" 2>&1 || fail "$name: the Rust writer failed: $(tail -3 "$tree/.writer.log")"

  compare_env "$CAPTURES/$name/env" "$tree/.env" "$name" ".env" || status=1
  compare_file "$CAPTURES/$name/admin-panel.env" "$tree/admin-panel/.env" "$name" "admin-panel/.env" || status=1
  compare_file "$CAPTURES/$name/cms.toml" "$tree/config/cms.toml" "$name" "config/cms.toml" || status=1
  compare_file "$CAPTURES/$name/config.toml" "$tree/config.toml" "$name" "config.toml" || status=1
  compare_tree "$CAPTURES/$name/generated" "$tree/config/generated" "$name" "config/generated" || status=1
  local retired
  for retired in .env.core .env.contest .env.worker .env.infra .env.tailscale .env.admin; do
    [[ -e "$tree/$retired" ]] || continue
    echo "config byte-diff: $name kept the retired split file $retired" >&2
    status=1
  done
  return "$status"
}

main() {
  build_writer
  [[ -f "$HASH_ORDER" ]] || fail "missing $HASH_ORDER"
  local case_dir tree cases=0
  for case_dir in "$CAPTURES"/*; do
    [[ -d "$case_dir" ]] || continue
    tree="$(mktemp -d)"
    check_case "$(basename "$case_dir")" "$tree" || {
      rm -rf "$tree"
      exit 1
    }
    rm -rf "$tree"
    cases=$((cases + 1))
  done
  [[ "$cases" -gt 0 ]] || fail "no captures under $CAPTURES"
  echo "config byte-diff: $cases case(s) match all five captured artifacts"
}

main "$@"
