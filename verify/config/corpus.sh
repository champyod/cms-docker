#!/usr/bin/env bash
# R.7.2 config writer corpus: a fixture config.toml goes in, the files the writer produces come out.
# Each case renders twice in two fresh trees; a case whose two renders differ is not a corpus, so
# capture refuses it. Once the Rust writer exists, `--check` compares its output against these files
# instead of re-rendering them.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
ROOT="$(cd "$HERE/../.." && pwd)"
readonly ROOT
readonly CASES="$HERE/cases"
readonly CAPTURES="$HERE/captures"

# writer path → name under the case's capture directory, so two files both called .env stay apart.
readonly OUTPUTS=(
  ".env:env"
  "config.toml:config.toml"
  "config/cms.toml:cms.toml"
  "admin-panel/.env:admin-panel.env"
  "config/generated:generated"
)

fail() {
  echo "config corpus: $1" >&2
  exit 2
}

# The writer asks docker about running containers and generates secrets with openssl; a capture has
# to answer neither, so its PATH carries stand-ins that name no container and never vary.
stub_path() {
  local bin="$1"
  mkdir -p "$bin"
  cat >"$bin/docker" <<'STUB'
#!/bin/sh
case "${1:-}" in
  ps) exit 0 ;;
esac
exit 1
STUB
  chmod +x "$bin/docker"
  cp "$HERE/stub/openssl" "$bin/openssl"
  chmod +x "$bin/openssl"
}

render() {
  local case_dir="$1" tree="$2"
  mkdir -p "$tree"
  git -C "$ROOT" archive --format=tar HEAD | tar -x -C "$tree"
  cp "$case_dir/config.toml" "$tree/config.toml"
  for seed in "$case_dir"/env.*; do
    [[ -e "$seed" ]] || continue
    cp "$seed" "$tree/.${seed##*/}"
  done
  : >"$tree/scripts/__preflight.sh"
  stub_path "$tree/.verify-bin"
  (
    cd "$tree"
    set -a
    # shellcheck source=/dev/null
    . "$case_dir/run.env"
    set +a
    PATH="$tree/.verify-bin:$PATH" CMS_STUB_DIR="$tree/.stub" bash scripts/__config_sync.sh >"$tree/.run.log" 2>&1
  ) || fail "writer failed for $(basename "$case_dir"): $(tail -3 "$tree/.run.log")"
}

collect() {
  local tree="$1" target="$2" pair rel name
  mkdir -p "$target"
  for pair in "${OUTPUTS[@]}"; do
    rel="${pair%%:*}"
    name="${pair#*:}"
    [[ -e "$tree/$rel" ]] || fail "writer produced no $rel"
    rm -rf "${target:?}/$name"
    cp -rp "$tree/$rel" "$target/$name"
  done
}

capture_case() {
  local case_dir="$1" name a b
  name="$(basename "$case_dir")"
  a="$(mktemp -d)"
  b="$(mktemp -d)"
  render "$case_dir" "$a/tree"
  render "$case_dir" "$b/tree"
  collect "$a/tree" "$a/capture"
  collect "$b/tree" "$b/capture"
  if ! diff -r "$a/capture" "$b/capture" >"$a/diff" 2>&1; then
    echo "config corpus: $name renders differently on two runs" >&2
    head -20 "$a/diff" >&2
    rm -rf "$a" "$b"
    exit 2
  fi
  rm -rf "${CAPTURES:?}/$name"
  mkdir -p "$CAPTURES"
  cp -r "$a/capture" "$CAPTURES/$name"
  check_reviewed "$name"
  rm -rf "$a" "$b"
  printf 'config corpus: captured %s (%s files)\n' "$name" \
    "$(find "$CAPTURES/$name" -type f | wc -l | tr -d ' ')"
}
# A captured file the repository ignores is a file no reviewer ever sees, so capture dies here
# instead of reporting a corpus that is silently missing one of the writer's outputs.
check_reviewed() {
  local name="$1" pair stored
  for pair in "${OUTPUTS[@]}"; do
    stored="${pair#*:}"
    if git -C "$ROOT" check-ignore -q "$CAPTURES/$name/$stored"; then
      fail "captured $stored under $name is git-ignored and would never be reviewed"
    fi
  done
}


capture_all() {
  local case_dir found=0
  for case_dir in "$CASES"/*; do
    [[ -d "$case_dir" ]] || continue
    capture_case "$case_dir"
    found=$((found + 1))
  done
  [[ "$found" -gt 0 ]] || fail "no cases under $CASES"
}

main() {
  case "${1:-}" in
    capture) capture_all ;;
    *) fail "usage: corpus.sh capture" ;;
  esac
}

main "$@"
