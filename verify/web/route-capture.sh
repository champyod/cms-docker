#!/usr/bin/env bash
# R.6.4 route capture: record the exact answer the panel gives to an unauthenticated request.
# Status, content type, location and body bytes are the contract; volatile headers are not.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly BASE="${1:-http://127.0.0.1:28991}"
readonly OUT="${2:-$HERE/captures/panel-api}"

header_tmp=""
entry_list=""
cleanup() {
  rm -f "$header_tmp" "$entry_list"
}
trap cleanup EXIT

# name|method|path
readonly TARGETS='unauth_home|GET|/
unauth_api_users|GET|/api/users
unauth_api_contests|GET|/api/contests
unauth_api_notifications_stream|GET|/api/notifications/stream'

fail() {
  echo "capture: $1" >&2
  exit 2
}

header_value() {
  (grep -i "^$1:" "$header_tmp" || true) | head -1 | sed -E "s/^$1: //I; s/\r$//" | tr -d '\n'
}

main() {
  mkdir -p "$OUT"
  local name method path code content_type location
  header_tmp="$(mktemp)"
  entry_list="$(mktemp)"
  while IFS='|' read -r name method path; do
    [[ -n "$name" ]] || continue
    code="$(curl -s --max-time 20 -X "$method" -o "$OUT/$name.body" -D "$header_tmp" -w '%{http_code}' "$BASE$path")" ||
      fail "$name did not answer on $BASE$path"
    content_type="$(header_value content-type)"
    location="$(header_value location)"
    printf '%s|%s|%s|%s|%s|%s|%s\n' \
      "$name" "$method" "$path" "$code" "${content_type:--}" "${location:--}" "$name.body" >> "$entry_list"
  done <<< "$TARGETS"
  {
    printf '{\n'
    printf '  "base": "%s",\n' "$BASE"
    printf '  "note": "Responses to unauthenticated requests. Status, content type, location and body bytes are the contract.",\n'
    printf '  "response": [\n'
    local first=1
    while IFS='|' read -r name method path code content_type location body_file; do
      [[ $first -eq 1 ]] || printf ',\n'
      first=0
      if [[ "$content_type" == "-" ]]; then content_type=""; fi
      if [[ "$location" == "-" ]]; then location=""; fi
      printf '    {"name": "%s", "method": "%s", "path": "%s", "status": %s, "content_type": "%s", "location": "%s", "body_file": "%s"}' \
        "$name" "$method" "$path" "$code" "$content_type" "$location" "$body_file"
    done < "$entry_list"
    printf '\n  ]\n}\n'
  } > "$OUT/captures.json"
  echo "capture: $OUT ($(grep -c '"name"' "$OUT/captures.json") responses from $BASE)"
}

main "$@"
