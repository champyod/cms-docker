#!/usr/bin/env bash
# R.6.4 route parity: replay the captured panel answers against any base URL and diff them.
# Status, content type, location and body bytes must match exactly; one difference fails the route.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BASE="${1:-}"
readonly CORPUS="${2:-$HERE/captures/panel-api}"
readonly CAPTURES="$CORPUS/captures.json"

body_tmp=""
header_tmp=""
cleanup() {
  rm -f "$body_tmp" "$header_tmp"
}
trap cleanup EXIT

fail() {
  echo "route: $1" >&2
  exit 2
}

header_value() {
  (grep -i "^$1:" "$header_tmp" || true) | head -1 | sed -E "s/^$1: //I; s/\r$//" | tr -d '\n'
}

main() {
  if [[ -z "$BASE" ]]; then
    fail "usage: route.sh <base-url> [corpus-dir]"
  fi
  [[ -f "$CAPTURES" ]] || fail "missing $CAPTURES"
  body_tmp="$(mktemp)"
  header_tmp="$(mktemp)"
  local name method path status content_type location body_file http got_ct got_loc total=0 failed=0
  while IFS=$'\t' read -r name method path status content_type location body_file; do
    [[ -n "$name" ]] || continue
    if [[ "$content_type" == "-" ]]; then content_type=""; fi
    if [[ "$location" == "-" ]]; then location=""; fi
    total=$((total + 1))
    if ! http="$(curl -s --max-time 20 -X "$method" -o "$body_tmp" -D "$header_tmp" -w '%{http_code}' "$BASE$path")"; then
      echo "MISSING $name: $BASE$path did not answer"
      failed=$((failed + 1))
      continue
    fi
    if [[ "$http" != "$status" ]]; then
      echo "DIFF $name: status $http, captured $status"
      failed=$((failed + 1))
      continue
    fi
    got_ct="$(header_value content-type)"
    if [[ "$got_ct" != "$content_type" ]]; then
      echo "DIFF $name: content type '$got_ct', captured '$content_type'"
      failed=$((failed + 1))
      continue
    fi
    got_loc="$(header_value location)"
    if [[ "$got_loc" != "$location" ]]; then
      echo "DIFF $name: location '$got_loc', captured '$location'"
      failed=$((failed + 1))
      continue
    fi
    if ! cmp -s "$body_tmp" "$CORPUS/$body_file"; then
      echo "DIFF $name: body differs from $body_file"
      failed=$((failed + 1))
      continue
    fi
    echo "OK $name: $method $path"
  done <<< "$(jq -r '.response[] | [.name, .method, .path, (.status | tostring), (if .content_type == "" then "-" else .content_type end), (if .location == "" then "-" else .location end), .body_file] | @tsv' "$CAPTURES")"
  if [[ "$failed" -ne 0 ]]; then
    echo "route: $failed of $total responses differ against $BASE" >&2
    exit 1
  fi
  echo "route: all $total responses match $BASE"
}

main "$@"
