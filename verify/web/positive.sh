#!/usr/bin/env bash
# Positive-answer corpus: the panel's answers for routes that need a row, captured over a stack seeded with
# that row, and replayed against cms-web. Reads only — a mutating probe would change the row the next probe
# describes, so the answers would depend on the order they were captured in.
#
# Run through the stack, which supplies BASE, SESSION_TOKEN and DATABASE_URL:
#   CMS_SEED_SQL=$PWD/verify/web/seed/reads.sql bash verify/web/panel-stack.sh bash verify/web/positive.sh capture
#   CMS_SEED_SQL=... bash verify/web/panel-stack.sh bash verify/web/positive.sh check

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly PROBES="$HERE/positive-probes.tsv"
readonly CAPTURES="$HERE/positive"
readonly BIN="${CMS_WEB_BIN:-$ROOT/backend/target/debug/cms-web}"
readonly PORT="${CMS_PARITY_WEB_PORT:-28992}"
readonly WEB_BASE="http://127.0.0.1:$PORT"

fail() {
  echo "positive: $1" >&2
  exit 2
}

web_pid=""
cleanup() {
  [[ -z "$web_pid" ]] || kill "$web_pid" 2>/dev/null || true
}
trap cleanup EXIT

fetch() {
  local method="$1" url="$2" out="$3"
  curl -s -o "$out.body" -D "$out.head" -w '%{http_code}' \
    -b "session=$SESSION_TOKEN" -X "$method" "${BASE}${url}"
}

capture_all() {
  local method url slug code index=0
  while IFS=$'\t' read -r method url; do
    [[ -n "$method" ]] || continue
    index=$((index + 1))
    slug="$(printf '%s' "$url" | tr '/?' '__')"
    mkdir -p "$CAPTURES/$slug"
    code="$(fetch "$method" "$url" "$CAPTURES/$slug/capture")"
    printf '%s\n' "$code" >"$CAPTURES/$slug/capture.code"
    grep -i '^content-type:' "$CAPTURES/$slug/capture.head" | sed -E 's/^[^:]+: /I;/; s/\r$//' >"$CAPTURES/$slug/capture.type"
    rm -f "$CAPTURES/$slug/capture.head"
    printf 'positive: captured %s %s → %s\n' "$method" "$url" "$code"
  done <"$PROBES"
}

start_web() {
  [[ -x "$BIN" ]] || fail "cms-web binary not found at $BIN"
  CMS_WEB_LISTEN="127.0.0.1:$PORT" "$BIN" >/tmp/positive-web.log 2>&1 &
  web_pid=$!
  local tries=0
  while [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$WEB_BASE/api/users" 2>/dev/null)" == "000" ]]; do
    tries=$((tries + 1))
    [[ "$tries" -lt 60 ]] || fail "cms-web did not start: $(tail -3 /tmp/positive-web.log)"
    sleep 0.5
  done
}

check_all() {
  local method url slug code work failed=0
  start_web
  work="$(mktemp -d)"
  while IFS=$'\t' read -r method url; do
    [[ -n "$method" ]] || continue
    slug="$(printf '%s' "$url" | tr '/?' '__')"
    code="$(curl -s -o "$work/body" -w '%{http_code}' -b "session=$SESSION_TOKEN" -X "$method" "${WEB_BASE}${url}")"
    if [[ "$code" != "$(cat "$CAPTURES/$slug/capture.code")" ]]; then
      echo "FAIL  $method $url: status $code, captured $(cat "$CAPTURES/$slug/capture.code")" >&2
      failed=1
    elif ! diff -q "$CAPTURES/$slug/capture.body" "$work/body" >/dev/null; then
      echo "FAIL  $method $url: body differs" >&2
      diff -u "$CAPTURES/$slug/capture.body" "$work/body" | head -20 >&2
      failed=1
    else
      printf 'ok    %s %s\n' "$method" "$url"
    fi
  done <"$PROBES"
  rm -rf "$work"
  [[ "$failed" -eq 0 ]] || exit 1
  echo "positive: every probe matches"
}

main() {
  [[ -n "${BASE:-}" && -n "${SESSION_TOKEN:-}" ]] || fail "run this through panel-stack.sh"
  case "${1:-}" in
    capture) capture_all ;;
    check) check_all ;;
    *) fail "usage: positive.sh capture|check" ;;
  esac
}

main "$@"
