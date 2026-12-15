#!/usr/bin/env bash
# R.6.5 API answer corpus: capture what the panel answers to an unauthenticated request for every
# exported method of every route handler, plus one method each route does not export, then replay
# those answers against any other server and fail on a single difference.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly SHAPES="$HERE/api-shapes.toml"
OUT="$HERE/captures/api-shapes.json"

header_tmp=""
body_tmp=""
cleanup() {
  rm -f "$header_tmp" "$body_tmp"
}
trap cleanup EXIT

fail() {
  echo "api-corpus: $1" >&2
  exit 2
}

header_value() {
  (grep -i "^$1:" "$header_tmp" || true) | head -1 | sed -E "s/^$1: //I; s/\r$//" | tr -d '\n'
}

# One line per probe: path, method, and whether the panel exports it.
probes() {
  local pattern="" list method probe probe_path
  while IFS= read -r line; do
    case "$line" in
      'path = '*) pattern="$(printf '%s' "$line" | sed -E 's/^path = "(.*)"$/\1/')" ;;
      'methods = '*) list="$(printf '%s' "$line" | sed -E 's/^methods = \[(.*)\]$/\1/; s/"//g')"
        probe_path="$(printf '%s' "$pattern" | sed -E 's#\[[^]]+\]#1#g')"
        for method in ${list//,/ }; do
          printf '%s\t%s\t%s\t1\t0\n' "$pattern" "$probe_path" "$method"
          case "$method" in
            POST|PUT|PATCH|DELETE) printf '%s\t%s\t%s\t1\t1\n' "$pattern" "$probe_path" "$method" ;;
          esac
        done
        probe="GET"
        case ",$list," in
          *,GET,*) probe="POST" ;;
        esac
        printf '%s\t%s\t%s\t0\t0\n' "$pattern" "$probe_path" "$probe"
        ;;
    esac
  done < "$SHAPES"
}

request() {
  local path=$1 method=$2 with_body=$3
  local code
  local args=(-X "$method")
  if [[ "$with_body" == "1" ]]; then
    args+=(-H "Content-Type: application/json" --data '{"probe":true}')
  fi
  if [[ "$WITH_SESSION" == "1" ]]; then
    args+=(-b "session=$SESSION_TOKEN")
  fi
  code="$(curl -s --max-time 10 "${args[@]}" -o "$body_tmp" -D "$header_tmp" -w '%{http_code}' "$BASE$path")" ||
    fail "$method $path did not answer"
  printf '%s\n' "$code"
}

capture() {
  local pattern path method exported body_sent code content_type entries
  entries="$(mktemp)"
  : > "$entries"
  while IFS=$'\t' read -r pattern path method exported body_sent; do
    if [[ "$WITH_SESSION" == "1" && "$path" == */stream ]]; then
      continue
    fi
    code="$(request "$path" "$method" "$body_sent")"
    content_type="$(header_value content-type)"
    jq -n --arg pattern "$pattern" --arg path "$path" --arg method "$method" --argjson exported "$exported" \
      --argjson body_sent "$body_sent" --argjson status "$code" --arg content_type "$content_type" \
      --arg body_b64 "$(base64 -w0 "$body_tmp")" \
      '{pattern: $pattern, path: $path, method: $method, exported: ($exported == 1), body_sent: ($body_sent == 1), status: $status, content_type: $content_type, body_b64: $body_b64}' >> "$entries"
  done < <(probes)
  local note="Answers to unauthenticated requests for every route handler, with and without a body."
  if [[ "$WITH_SESSION" == "1" ]]; then
    note="Answers to authenticated requests for every route handler, with and without a body. Routes that stream (paths ending in /stream) are left out: they never finish, so a deadline cannot capture them."
  fi
  jq -s --arg note "$note" '{"note": $note, "answer": .}' "$entries" > "$OUT"
  rm -f "$entries"
  printf 'api-corpus: captured %s answers in %s\n' "$(jq '.answer | length' "$OUT")" "$OUT"
}

check() {
  local total=0 failed=0
  local expected_path expected_method expected_status expected_type expected_body
  local code content_type body
  while IFS=$'\t' read -r expected_path expected_method expected_status expected_type expected_body expected_body_sent; do
    [[ "$expected_type" == "-" ]] && expected_type=""
    [[ "$expected_body" == "-" ]] && expected_body=""
    total=$((total + 1))
    if ! code="$(request "$expected_path" "$expected_method" "$expected_body_sent")"; then
      echo "MISSING $expected_method $expected_path: no answer"
      failed=$((failed + 1))
      continue
    fi
    content_type="$(header_value content-type)"
    body="$(base64 -w0 "$body_tmp")"
    if [[ "$code" != "$expected_status" ]]; then
      echo "DIFF $expected_method $expected_path: status $code, captured $expected_status"
      failed=$((failed + 1))
    elif [[ "$content_type" != "$expected_type" ]]; then
      echo "DIFF $expected_method $expected_path: content type '$content_type', captured '$expected_type'"
      failed=$((failed + 1))
    elif [[ "$body" != "$expected_body" ]]; then
      echo "DIFF $expected_method $expected_path: body differs"
      failed=$((failed + 1))
    fi
  done < <(jq -r '.answer[] | [.path, .method, (.status | tostring), (if .content_type == "" then "-" else .content_type end), (if .body_b64 == "" then "-" else .body_b64 end), (if .body_sent then "1" else "0" end)] | @tsv' "$OUT")
  printf 'api-corpus: %s answers, %s failed\n' "$total" "$failed"
  [[ "$failed" -eq 0 ]]
}

main() {
  local mode="${1:-}"
  BASE="${2:-${BASE:-}}"
  WITH_SESSION=0
  [[ -n "$BASE" ]] || fail "usage: api-corpus.sh capture|check <base-url> [corpus] [auth]"
  if [[ -n "${3:-}" ]]; then
    OUT="$3"
  fi
  if [[ "${4:-}" == "auth" ]]; then
    [[ -n "${SESSION_TOKEN:-}" ]] || fail "auth mode needs SESSION_TOKEN from the panel stack"
    WITH_SESSION=1
  fi
  header_tmp="$(mktemp)"
  body_tmp="$(mktemp)"
  case "$mode" in
    capture) capture ;;
    check) check ;;
    *) fail "usage: api-corpus.sh capture|check <base-url> [corpus] [auth]" ;;
  esac
}

main "$@"
