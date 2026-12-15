#!/usr/bin/env bash
# R.6.6 React panel route: build web/, serve the build on loopback, and compare the HTML the route
# answers with the tracked capture byte for byte, so a change in what the browser receives fails
# the check instead of passing unnoticed.
# Usage: react.sh [--capture]   --capture rewrites the tracked capture from the current build.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
readonly HERE ROOT
readonly WEB="$ROOT/web"
readonly PORT="${CMS_WEB_REACT_PORT:-28990}"
readonly ROUTE="${CMS_WEB_REACT_ROUTE:-/users}"
readonly CAPTURE="$WEB/verify/users.html"

server_pid=""
server_log=""
build_log=""
served=""

stop_server() {
  [[ -n "$server_pid" ]] || return 0
  kill "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
  server_pid=""
}

cleanup() {
  stop_server
  if [[ -n "$server_log" ]]; then rm -f "$server_log"; fi
  if [[ -n "$build_log" ]]; then rm -f "$build_log"; fi
  if [[ -n "$served" ]]; then rm -f "$served"; fi
  server_log=""
  build_log=""
  served=""
}
trap cleanup EXIT INT TERM

fail() {
  printf 'react: %s\n' "$1" >&2
  exit 2
}

port_open() {
  (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null
}

check_port() {
  [[ "$PORT" =~ ^[0-9]+$ ]] || fail "CMS_WEB_REACT_PORT must be a port number, got $PORT"
  if [[ "$PORT" == "3000" ]] || ((PORT >= 28991 && PORT <= 28999)); then
    fail "port $PORT is claimed by another check; pick one outside 28991-28999 and 3000"
  fi
}

# The build runs the same tsc and vite the package script names, straight from node_modules: on
# this host `npm run` prints the script and exits 220 without executing it.
build() {
  command -v node >/dev/null 2>&1 || fail "node is not on PATH, so the React build cannot run"
  [[ -x "$WEB/node_modules/.bin/vite" ]] || fail "web/node_modules is missing; install with: npm --prefix $WEB ci"
  ( cd "$WEB" && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build ) > "$build_log" 2>&1 ||
    {
      cat "$build_log" >&2
      fail "the React build failed"
    }
}

start() {
  ( cd "$WEB" && exec ./node_modules/.bin/vite preview --host 127.0.0.1 --port "$PORT" --strictPort ) \
    > "$server_log" 2>&1 &
  server_pid=$!
}

wait_for_route() {
  local attempts=0
  while ! curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:$PORT$ROUTE" 2>/dev/null; do
    if ! kill -0 "$server_pid" 2>/dev/null; then
      cat "$server_log" >&2
      fail "the preview server exited before answering"
    fi
    attempts=$((attempts + 1))
    if ((attempts >= 60)); then
      cat "$server_log" >&2
      fail "no answer on 127.0.0.1:$PORT$ROUTE within 60s"
    fi
    sleep 1
  done
}

capture() {
  served="$(mktemp)"
  curl -fsS --max-time 10 "http://127.0.0.1:$PORT$ROUTE" > "$served" ||
    fail "$ROUTE did not answer on 127.0.0.1:$PORT"
}

write_capture() {
  mkdir -p "$(dirname "$CAPTURE")"
  cp "$served" "$CAPTURE"
  chmod 0644 "$CAPTURE"
  printf 'react: captured %s to %s (%s bytes)\n' "$ROUTE" "$CAPTURE" "$(wc -c < "$served" | tr -d ' ')"
}

compare() {
  [[ -f "$CAPTURE" ]] || fail "missing $CAPTURE; run: bash verify/web/react.sh --capture"
  if ! cmp -s "$CAPTURE" "$served"; then
    diff -u "$CAPTURE" "$served" >&2 || true
    fail "$ROUTE differs from $CAPTURE by at least one byte"
  fi
  printf 'react: %s matches %s (%s bytes, served on 127.0.0.1:%s)\n' \
    "$ROUTE" "$CAPTURE" "$(wc -c < "$served" | tr -d ' ')" "$PORT"
}

# The served shell is one claim; the rendered row is another. This mounts the same bundle in jsdom
# against a stub answer, so a page that never calls the API or ignores its fields fails here.
render_check() {
  local output
  if ! output="$( cd "$HERE/../../web" && node verify/render.mjs 2>&1 )"; then
    printf '%s\n' "$output" >&2
    fail "the page did not render the stub row"
  fi
  printf '%s\n' "$output"
}

main() {
  case "${1:-}" in
    "" | --capture) ;;
    *) fail "usage: react.sh [--capture]" ;;
  esac
  check_port
  if port_open; then fail "127.0.0.1:$PORT is already in use"; fi
  server_log="$(mktemp)"
  build_log="$(mktemp)"
  build
  start
  wait_for_route
  capture
  if [[ "${1:-}" == "--capture" ]]; then
    write_capture
  else
    compare
  fi
  render_check
  stop_server
  if port_open; then
    fail "the preview server is still answering on 127.0.0.1:$PORT after the kill"
  fi
}

main "$@"
