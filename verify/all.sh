#!/usr/bin/env bash
# One gate over everything proven so far. Each step is an existing check; this script only runs
# them in order and stops the report on the first failure, naming what broke.
# Docker steps are opt-in with --with-docker because they start throwaway stacks.

set -uo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/.."
WITH_DOCKER=0
if [[ "${1:-}" == "--with-docker" ]]; then
  WITH_DOCKER=1
fi

FAILED=0
SKIPPED=0

step() {
  local name=$1
  shift
  printf '... %s\n' "$name"
  if "$@" >/dev/null 2>&1; then
    printf 'PASS %s\n' "$name"
  else
    printf 'FAIL %s\n' "$name"
    FAILED=$((FAILED + 1))
  fi
}

skip() {
  printf 'SKIP %s (%s)\n' "$1" "$2"
  SKIPPED=$((SKIPPED + 1))
}

shellcheck_all() {
  find "$ROOT/verify" -name '*.sh' -print0 | xargs -0 shellcheck
}

backend_bins() {
  ( cd "$ROOT/backend" && cargo build --workspace --bins --quiet )
}

web_modules() {
  [[ -d "$ROOT/web/node_modules" ]] || npm --prefix "$ROOT/web" ci --silent
}

rust_tests() {
  ( cd "$ROOT/backend" && cargo test --workspace --quiet )
}

types_deterministic() {
  ( cd "$ROOT" && bash verify/data/types.sh >/dev/null && git diff --exit-code -- verify/data/types.toml >/dev/null )
}

order_census() {
  ( cd "$ROOT" && bash verify/data/order-census.sh >/dev/null && git diff --exit-code -- verify/data/order-census.toml >/dev/null )
}

training_spec() {
  ( cd "$ROOT" && ./cms verify spec-fresh )
}

corpus_is_fresh() {
  local script=$1
  local file=$2
  ( cd "$ROOT" && bash "verify/data/$script" >/dev/null && git diff --exit-code -- "verify/data/$file" >/dev/null )
}

web_census() {
  ( cd "$ROOT" && bash verify/web/census.sh --check >/dev/null )
}

web_parity() {
  ( cd "$ROOT" && bash verify/web/parity.sh --check >/dev/null )
}

web_queue() {
  ( cd "$ROOT" && bash verify/web/queue.sh --check >/dev/null )
}

api_shapes() {
  ( cd "$ROOT" && bash verify/web/api-shapes.sh --check >/dev/null )
}

panel_api_corpus() {
  ( cd "$ROOT" && bash verify/web/panel-stack.sh bash verify/web/api-corpus.sh capture >/dev/null &&
    git diff --exit-code -- verify/web/captures/api-shapes.json >/dev/null )
}

react_page() {
  ( cd "$ROOT" && bash verify/web/react.sh >/dev/null )
}

rpc_parity() {
  ( cd "$ROOT" && bash verify/rpc/parity.sh >/dev/null )
}

auth_reads() {
  ( cd "$ROOT" && bash verify/web/panel-stack.sh bash verify/web/auth-parity.sh >/dev/null )
}

positive_reads() {
  ( cd "$ROOT" && CMS_SEED_SQL="$ROOT/verify/web/seed/reads.sql" \
      bash verify/web/panel-stack.sh bash verify/web/positive.sh check >/dev/null )
}

retire_gate() {
  ( cd "$ROOT" && bash verify/retire/gate.sh >/dev/null )
}

moving_census() {
  ( cd "$ROOT" && bash verify/control-plane/census.sh --check >/dev/null )
}

verb_inventory() {
  ( cd "$ROOT" && bash verify/control-plane/verbs.sh --check >/dev/null )
}

dispatch_inventory() {
  ( cd "$ROOT" && bash verify/control-plane/dispatch.sh --check >/dev/null )
}

route_inventory() {
  ( cd "$ROOT" && bash verify/control-plane/routes.sh --check >/dev/null )
}

config_bytes() {
  ( cd "$ROOT" && bash verify/config/byte-diff.sh >/dev/null )
}

destructive_guard() {
  ( cd "$ROOT" && bash verify/control-plane/destructive.sh check >/dev/null )
}

cli_answers() {
  ( cd "$ROOT/backend" && cargo build --quiet -p cms-cli ) || return 1
  ( cd "$ROOT" && bash verify/control-plane/answers.sh check >/dev/null )
}

db_class() {
  ( cd "$ROOT" && bash verify/control-plane/db-class.sh check >/dev/null )
}

doctor_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class doctor >/dev/null )
}

secrets_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class secrets >/dev/null )
}

config_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class config >/dev/null )
}

panel_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class panel >/dev/null )
}

contest_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class contest >/dev/null )
}
tool_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class tool >/dev/null )
}
backup_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class backup >/dev/null )
}
status_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class status >/dev/null )
}

funnel_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class funnel >/dev/null )
}

tailscale_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class tailscale >/dev/null )
}

worker_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class worker >/dev/null )
}

monitor_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class monitor >/dev/null )
}

offsite_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class offsite >/dev/null )
}

proxy_reload_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class proxy-reload >/dev/null )
}

contest_dns_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class contest-dns >/dev/null )
}

certbot_status_class() {
  ( cd "$ROOT" && bash verify/control-plane/class.sh check --class certbot-status >/dev/null )
}

main() {
  step "backend binaries build" backend_bins
  step "web dependencies installed" web_modules
  step "deletion gate" retire_gate
  step "control plane census matches the tree" moving_census
  step "verb inventory matches cms" verb_inventory
  step "config writer matches the captured answers" config_bytes
  step "destructive gate answers like the shell" destructive_guard
  step "the CLI's help answers like the shell" cli_answers
  step "the db class answers like the shell" db_class
  step "the doctor class answers like the shell" doctor_class
  step "doctor is answered by Rust" bash "$ROOT/tests/test_doctor_rust.sh"
  step "the secrets class answers like the shell" secrets_class
  step "secrets audit is answered by Rust" bash "$ROOT/tests/test_secrets_rust.sh"
  step "the config class answers like the shell" config_class
  step "config sync runs in Rust" bash "$ROOT/tests/test_config_sync_rust.sh"
  step "the panel class answers like the shell" panel_class
  step "panel verb is answered by Rust" bash "$ROOT/tests/test_panel_rust.sh"
  step "the contest class answers like the shell" contest_class
  step "contest set-active is answered by Rust" bash "$ROOT/tests/test_contest_set_active.sh"
  step "contest create is answered by Rust" bash "$ROOT/tests/test_contest_create.sh"
  step "the tool class answers like the shell" tool_class
  step "tool helpers are answered by Rust" bash "$ROOT/tests/test_owner_url.sh"
  step "the backup class answers like the shell" backup_class
  step "backup dispatcher is answered by Rust" bash "$ROOT/tests/test_backup_rust.sh"
  step "the status class answers like the shell" status_class
  step "status verb is answered by Rust" bash "$ROOT/tests/test_status_rust.sh"
  step "host privilege signal answers from cms-status" bash "$ROOT/tests/test_host_privilege_signal.sh"
  step "the funnel class answers like the shell" funnel_class
  step "funnel is answered by Rust" bash "$ROOT/tests/test_funnel_rust.sh"
  step "the tailscale class answers like the shell" tailscale_class
  step "tailscale is answered by Rust" bash "$ROOT/tests/test_tailscale_rust.sh"
  step "the worker class answers like the shell" worker_class
  step "the monitor class answers like the shell" monitor_class
  step "monitor arguments are answered by Rust" bash "$ROOT/tests/test_monitor_rust.sh"
  step "the offsite class answers like the shell" offsite_class
  step "backup offsite is answered by Rust" bash "$ROOT/tests/test_offsite_rust.sh"
  step "the proxy-reload class answers like the shell" proxy_reload_class
  step "domain proxy reload is answered by Rust" bash "$ROOT/tests/test_proxy_reload_rust.sh"
  step "the contest-dns class answers like the shell" contest_dns_class
  step "contest dns refresh is answered by Rust" bash "$ROOT/tests/test_contest_dns_rust.sh"
  step "the certbot-status class answers like the shell" certbot_status_class
  step "certbot status is answered by Rust" bash "$ROOT/tests/test_certbot_status_rust.sh"
  step "worker list is answered by Rust" bash "$ROOT/tests/test_worker_rust.sh"
  step "db init executes in Rust" bash "$ROOT/tests/test_db_init_rust.sh"
  step "db sync executes in Rust" bash "$ROOT/tests/test_db_sync_rust.sh"
  step "db migrate verifies in Rust" bash "$ROOT/tests/test_db_migrate_verify_rust.sh"
  step "shellcheck every verify script" shellcheck_all
  step "backend test suite" rust_tests
  step "dispatch table matches the catalog" dispatch_inventory
  step "routing inventory matches cms and the TUI binary" route_inventory
  step "type table regenerates" types_deterministic
  step "order census regenerates" order_census
  step "panel census matches the tree" web_census
  step "port queue matches the tree" web_queue
  step "parity checklist matches the tree" web_parity
  step "api shapes match the tree" api_shapes
  step "the React page serves as captured" react_page
  step "measurement spec is fresh" training_spec
  step "logged service methods replay equal" rpc_parity
  if [[ "$WITH_DOCKER" -eq 1 ]]; then
    step "schema builds from Rust migrations" bash "$ROOT/verify/data/rust-migrate.sh"
    step "order rule holds on a fixture" bash "$ROOT/verify/data/order.sh"
    step "white diff corpus is fresh" corpus_is_fresh whitediff-corpus.sh whitediff-corpus.json
    step "stats corpus is fresh" corpus_is_fresh stats-corpus.sh stats-corpus.json
    step "skeleton twin rule" bash "$ROOT/verify/twin/stack.sh"
    step "API answers match the panel" panel_api_corpus
    step "signed-in reads match the panel" auth_reads
    step "positive reads match the panel" positive_reads
  else
    skip "schema from Rust migrations" "needs --with-docker"
    skip "order rule on a fixture" "needs --with-docker"
    skip "API answers against the panel" "needs --with-docker"
    skip "signed-in reads against the panel" "needs --with-docker"
    skip "positive reads against the panel" "needs --with-docker"
    skip "skeleton twin rule" "needs --with-docker"
    skip "white diff corpus" "needs --with-docker"
    skip "stats corpus" "needs --with-docker"
  fi
  printf 'gate: %s failed, %s skipped\n' "$FAILED" "$SKIPPED"
  [[ "$FAILED" -eq 0 ]]
}

main "$@"
