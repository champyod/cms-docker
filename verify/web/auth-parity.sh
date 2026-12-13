#!/usr/bin/env bash
# Signed-in parity: replay the captured authenticated answers against cms-web over the stack's
# database, then compare the ported routes, one real contest patch and the audit chain against the
# panel that answers the same requests.
#
# Run it as panel-stack's command slot, which supplies BASE, SESSION_TOKEN, AUTH_SECRET and
# DATABASE_URL:
#   bash verify/web/panel-stack.sh bash verify/web/auth-parity.sh
# The relay binary defaults to backend/target/debug/cms-web; override it with CMS_WEB_BIN.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly CORPUS="$HERE/captures/api-shapes-auth.json"
readonly UNAUTH="$HERE/captures/api-shapes.json"
readonly BIN="${CMS_WEB_BIN:-$ROOT/backend/target/debug/cms-web}"
readonly PORT="${CMS_PARITY_WEB_PORT:-28992}"

# WHY a recorded list rather than a count: a count hides a regression inside one number, while the
# list fails on both directions — a new difference appears, or a fixed one leaves a stale row.
readonly UNPORTED="$HERE/unported-answers.txt"

WORK="$(mktemp -d)"
WEB_PID=""
failed=0

cleanup() {
  if [[ -n "$WEB_PID" ]]; then kill "$WEB_PID" 2>/dev/null || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "auth-parity: $1" >&2
  exit 2
}

problem() {
  printf 'FAIL  %s\n' "$1"
  failed=1
}

pass() {
  printf 'ok    %s\n' "$1"
}

# A missing input is a setup failure, not a parity difference: name it and stop before any request.
[[ -n "${BASE:-}" ]] || fail "BASE is not set: run this through verify/web/panel-stack.sh"
[[ -n "${SESSION_TOKEN:-}" ]] || fail "SESSION_TOKEN is not set: the stack that minted the cookie must export it"
[[ -n "${AUTH_SECRET:-}" ]] || fail "AUTH_SECRET is not set: the relay cannot verify the session cookie without it"
[[ -n "${DATABASE_URL:-}" ]] || fail "DATABASE_URL is not set: the stack must export the URL its schema lives on"
[[ "$PORT" != "28990" ]] || fail "port 28990 carries the operator stack: set CMS_PARITY_WEB_PORT to another loopback port"
[[ -x "$BIN" ]] || fail "cms-web binary not found at $BIN: build it with cargo build -p cms-web"
[[ -r "$CORPUS" ]] || fail "corpus not readable at $CORPUS"
if [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/api/users" 2>/dev/null)" == "000" ]]; then
  fail "the panel stack is not answering on $BASE"
fi

psql_db() {
  if command -v psql >/dev/null 2>&1; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"
  else
    docker exec -i "${CMS_PANEL_DB_CONTAINER:-cms-web-db}" psql -U cmsuser -d cmsdb -v ON_ERROR_STOP=1 -q "$@"
  fi
}

seed() {
  if ! psql_db >"$WORK/sql.log" 2>&1 <<< "$1"; then
    sed -n '1,6p' "$WORK/sql.log" >&2
    fail "the stack database refused a seed statement: DATABASE_URL is wrong or the schema is absent"
  fi
}

if ! bash "$HERE/api-corpus.sh" capture "$BASE" "$WORK/api-shapes.json" >"$WORK/capture.log" 2>&1; then
  problem "the panel did not answer the unauthenticated capture"
  sed -n '1,6p' "$WORK/capture.log"
elif cmp -s "$WORK/api-shapes.json" "$UNAUTH"; then
  pass "unauthenticated: $(jq '.answer | length' "$WORK/api-shapes.json") answers, byte-identical to captures/api-shapes.json"
else
  problem "the unauthenticated capture differs from captures/api-shapes.json"
  diff "$WORK/api-shapes.json" "$UNAUTH" | head -10
fi

# WHY before the first signed-in request: both servers then read the same effective set, and the
# panel's one-minute permission cache cannot disagree with the relay's per-request lookup.
seed "SET cms.actor = 'system:migration';
INSERT INTO permissions (key, module, verb) VALUES ('participation:list', 'participation', 'list') ON CONFLICT (key) DO NOTHING;
INSERT INTO group_permissions (group_id, permission_id)
  SELECT g.id, p.id FROM groups g, permissions p WHERE g.name = 'root' AND p.key = 'participation:list'
  ON CONFLICT DO NOTHING;"

export CMS_WEB_LISTEN="127.0.0.1:$PORT"
export CMS_RANKING_LIB_DIR="$WORK/ranking"
mkdir -p "$CMS_RANKING_LIB_DIR/avatars"
readonly WEB_BASE="http://$CMS_WEB_LISTEN"

"$BIN" >"$WORK/web.log" 2>&1 &
WEB_PID=$!
tries=0
until [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$WEB_BASE/api/users" 2>/dev/null)" != "000" ]]; do
  tries=$((tries + 1))
  [[ "$tries" -le 50 ]] || fail "cms-web did not answer on $WEB_BASE"
  sleep 0.2
done

bash "$HERE/api-corpus.sh" check "$WEB_BASE" "$CORPUS" auth >"$WORK/full.log" 2>&1 || true
total="$(jq '.answer | length' "$CORPUS")"
grep '^DIFF ' "$WORK/full.log" | sort >"$WORK/unported.txt" || true
diffs="$(wc -l <"$WORK/unported.txt" | tr -d ' ')"
if [[ "$(grep -c "api-corpus: $total answers" "$WORK/full.log" || true)" -ne 1 ]]; then
  problem "the corpus replay did not report $total answers"
  sed -n '1,6p' "$WORK/full.log"
elif [[ "${CMS_CAPTURE_UNPORTED:-0}" == "1" ]]; then
  cp "$WORK/unported.txt" "$UNPORTED"
  pass "signed-in corpus: recorded $diffs differing answers in $UNPORTED"
elif [[ ! -f "$UNPORTED" ]]; then
  problem "signed-in corpus: missing $UNPORTED (record it once with CMS_CAPTURE_UNPORTED=1)"
elif ! diff -u "$UNPORTED" "$WORK/unported.txt" >"$WORK/unported.diff"; then
  problem "signed-in corpus: the differing answers moved; port the new ones and drop the fixed rows from $UNPORTED"
  sed -n '1,20p' "$WORK/unported.diff"
else
  pass "signed-in corpus: $total answers, $diffs differ exactly as recorded, $((total - diffs)) identical"
fi

jq '{note, answer: [.answer[] | select(.status == 200)]}' "$CORPUS" >"$WORK/successes.json"
bash "$HERE/api-corpus.sh" check "$WEB_BASE" "$WORK/successes.json" auth >"$WORK/ported.log" 2>&1 || true
expected="$(jq '.answer | length' "$WORK/successes.json")"
if [[ "$(grep -c "api-corpus: $expected answers, 0 failed" "$WORK/ported.log" || true)" -ne 1 ]]; then
  problem "ported routes: expected $expected answers with 0 failed"
  sed -n '1,10p' "$WORK/ported.log"
else
  pass "ported routes: $expected answers, 0 failed (status, content type and body bytes)"
fi

seed "SET cms.actor = 'system:migration';
INSERT INTO users (id, first_name, last_name, username, password, email, timezone, preferred_languages, status, organization, country)
  VALUES (1, 'Ada', 'Lovelace', 'ada', 'x', 'ada@example.org', 'UTC', ARRAY['en','th'], 'active', 'Analytical', 'UK'),
         (2, 'Grace', 'Hopper', 'grace', 'x', NULL, NULL, ARRAY['en'], NULL, NULL, NULL);
INSERT INTO teams (id, code, name, registerable) VALUES (1, 'team-one', 'Team One', true);
INSERT INTO contests (id, name, description, allowed_localizations, languages, submissions_download_allowed,
  allow_questions, allow_user_tests, allow_unofficial_submission_before_analysis_mode, block_hidden_participations,
  allow_password_authentication, allow_registration, ip_restriction, ip_autologin, token_mode, token_min_interval,
  token_gen_initial, token_gen_number, token_gen_interval, start, stop, analysis_enabled, analysis_start, analysis_stop,
  evaluation_throttle_delay_s, evaluation_throttle_window_s, evaluation_throttle_max, evaluation_final_open,
  queue_fairness_penalty_seconds, score_precision, is_active)
  VALUES (1, 'seed-one', 'seeded', ARRAY['en'], ARRAY['en'], true, true, false, false, false, true, false, false, false,
    'disabled', '0 seconds', 0, 0, '30 minutes', '2026-01-01 00:00:00', '2026-02-01 00:00:00', false,
    '2026-02-02 00:00:00', '2026-02-03 00:00:00', 0, 0, 0, false, 0, 0, true),
         (2, 'seed-two', 'seeded', ARRAY['en'], ARRAY['en'], true, true, false, false, false, true, false, false, false,
    'disabled', '0 seconds', 0, 0, '30 minutes', '2026-01-01 00:00:00', '2026-02-01 00:00:00', false,
    '2026-02-02 00:00:00', '2026-02-03 00:00:00', 0, 0, 0, false, 0, 0, false);
INSERT INTO participations (id, contest_id, user_id, team_id, delay_time, extra_time, hidden, unrestricted)
  VALUES (1, 1, 1, 1, '0 seconds', '0 seconds', false, false), (2, 1, 2, NULL, '0 seconds', '0 seconds', false, false);
INSERT INTO contest_usernames (id, participation_id, contest_id, user_id, username)
  VALUES (1, 1, 1, 1, 'ada-display');
INSERT INTO contestant_groups (id, name, description) VALUES (1, 'group-a', 'first'), (2, 'group-b', NULL);
INSERT INTO contestant_group_memberships (id, user_id, group_id) VALUES (1, 1, 1), (2, 2, 1), (3, 2, 2);
INSERT INTO tasks (id, name, title, submission_format, primary_statements, token_mode, token_min_interval,
  token_gen_initial, token_gen_number, token_gen_interval, feedback_level, score_precision, score_mode)
  VALUES (1, 'task-one', 'Task One', ARRAY['file']::filename_schema_array, ARRAY['en'], 'disabled', '0 seconds', 0, 0,
    '30 minutes', 'full', 0, 'max');
INSERT INTO datasets (id, task_id, description, autojudge, task_type, task_type_parameters, score_type, score_type_parameters)
  VALUES (1, 1, 'dataset one', false, 'batch', '{}'::jsonb, 'max', '{}'::jsonb);
INSERT INTO managers (id, dataset_id, filename, digest) VALUES (1, 1, 'manager-b.txt', repeat('a', 40)),
  (2, 1, 'manager-a.txt', repeat('b', 40));"

compare() {
  local url=$1 panel web
  panel="$(curl -s -b "session=$SESSION_TOKEN" "$BASE$url")"
  web="$(curl -s -b "session=$SESSION_TOKEN" "$WEB_BASE$url")"
  if [[ "$panel" == "$web" ]]; then
    return 0
  fi
  printf 'DIFF  %s\n  panel: %s\n  web:   %s\n' "$url" "$panel" "$web"
  return 1
}

rows_same=0
rows=0
for url in \
  "/api/users" \
  "/api/users?perPage=1" \
  "/api/users?perPage=1&page=2" \
  "/api/users?perPage=150" \
  "/api/users?sort=name&dir=desc" \
  "/api/users?sort=contests&dir=asc" \
  "/api/users?search=ad" \
  "/api/users?search=nobody" \
  "/api/users?page=abc" \
  "/api/users?sort=email" \
  "/api/contestant-groups" \
  "/api/contest-usernames?contest_id=1&user_id=1" \
  "/api/contest-usernames?contest_id=1&user_id=2" \
  "/api/datasets/1/managers" \
  "/api/datasets/2/managers" \
  "/api/datasets/abc/managers" \
  "/api/ranking/logo"; do
  rows=$((rows + 1))
  compare "$url" && rows_same=$((rows_same + 1))
done
if [[ "$rows_same" -eq "$rows" ]]; then
  pass "seeded rows: $rows answers identical (users paging/sorting/search, groups, usernames, managers, logo)"
else
  problem "seeded rows: $rows_same of $rows answers identical"
fi

PATCH='{"description":"replayed by both","allow_questions":true,"max_submission_number":5,"languages":["en"],"start":"2026-01-02T03:04:05Z","token_mode":"disabled","timezone":"UTC","score_precision":2}'
panel_put="$(curl -s -b "session=$SESSION_TOKEN" -X PUT -H 'Content-Type: application/json' -d "$PATCH" "$BASE/api/contests/1")"
web_put="$(curl -s -b "session=$SESSION_TOKEN" -X PUT -H 'Content-Type: application/json' -d "$PATCH" "$WEB_BASE/api/contests/2")"
dump_row() {
  psql_db -tA -c "SET cms.actor = 'system:migration';
    SELECT description, allow_questions, max_submission_number, languages, start, timezone, score_precision
      FROM contests WHERE id = $1;"
}
panel_row="$(dump_row 1)"
web_row="$(dump_row 2)"
if [[ "$panel_put" != "$web_put" ]]; then
  problem "contest patch: the two answers differ"
  printf '  panel: %s\n  web:   %s\n' "$panel_put" "$web_put"
elif [[ "$panel_row" != "$web_row" ]]; then
  problem "contest patch: the two written rows differ"
  printf '  panel row: %s\n  web row:   %s\n' "$panel_row" "$web_row"
else
  pass "contest patch: same answer, same row ($panel_row)"
fi

broken="$(psql_db -tA -c "SET cms.actor = 'system:migration';
  SELECT count(*) FROM audit_log a JOIN audit_log b ON b.id = a.id - 1
   WHERE a.prev_hash IS DISTINCT FROM b.entry_hash;")"
head_rows="$(psql_db -tA -c "SET cms.actor = 'system:migration';
  SELECT count(*) FROM audit_log WHERE verb = 'contest:update' AND entity = 'contest' AND entity_id = '2';")"
head_row="$(psql_db -tA -c "SET cms.actor = 'system:migration';
  SELECT verb || ' ' || entity || ' ' || coalesce(entity_id, '') || ' ' || coalesce(prev_hash, '-')
    FROM audit_log ORDER BY id DESC LIMIT 1;")"
if [[ "$broken" != "0" ]]; then
  problem "audit chain: $broken link(s) broken"
elif [[ "$head_rows" != "1" ]]; then
  problem "audit chain: the relay filed $head_rows row(s) for its contest patch, expected 1"
elif [[ ! "$head_row" == contest:update* ]]; then
  problem "audit chain: the head row is '$head_row', not the relay's contest update"
else
  pass "audit chain: 0 broken links, head row '$head_row' (chained to the panel's last hash)"
fi

if [[ "$failed" -ne 0 ]]; then
  echo "auth-parity: checks failed; relay log follows" >&2
  tail -20 "$WORK/web.log" >&2 || true
  exit 1
fi
echo "auth-parity: all checks passed"
