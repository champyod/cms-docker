#!/usr/bin/env bash
# One answer-check tool for every control-plane verb class: a row says the shell's answer for a shape,
# and `check` replays it against the binary under test, comparing stdout, stderr and the exit code
# byte for byte.
#
# Usage: class.sh <capture|check> --class <name> [--leaf <id>]
#
# A class is named in `classes.tsv` (`class  verb  binary  directory  verb_arg`, one tab-separated row
# per class plus its header): its rows are `verify/control-plane/<directory>-cases.tsv` and its
# captures live under `<directory>/<row>/` (`stdout`, `stderr`, `exit`, `order`). `CMS_CLASS_BIN`
# overrides the binary path for one run; a relative path is resolved against the repo root.
# `verb_arg` says whether the binary takes the verb word as its first argument: `yes` for `cms-db`
# (`cms-db migrate --help`), `no` for `cms-doctor` (`cms-doctor --help`), where the verb is the shim's
# and the binary's first argument is the operator's.
# The `doctor` captures are re-baselined: the script's usage line names its own `$0` basename
# (`__preflight.sh`), but the operator types `./cms doctor`, so the capture says `./cms doctor`.
# That is the one approved difference between the shell answer and the Rust one.
# The `secrets` captures are re-baselined the same way: the script's usage line names `__secrets-rotate.sh`
# and the operator types `./cms secrets`.
# The `panel` captures: a valid shape's answer is the entry's (`bun src/cli/main.ts`, stubbed in the
# sandbox), and `scripts/__panel_action.sh` is the shell reference for the bun and entry refusals.
# The parser's own answers (usage for no argument or a help word, and every `cms panel: <message>`
# refusal) cannot be taken from the shell here: `main.ts` needs `admin-panel/node_modules` to run,
# which this checkout does not install, so those rows are re-baselined from `panel.ts` / `main.ts`
# (`ref` is `-`) and their capture is a recorded baseline, never re-recorded.
# The `config` captures carry no approved difference: `scripts/__config_sync.sh` prints only its own log
# lines, so every row of that class is the script's bytes verbatim. Its rows run in the class's sandbox
# trees (`classes/config/sandbox.sh`, scenario `dry-run`) and the stub `openssl` there is driven by
# `CMS_STUB_DIR`, which the sandbox prints beside `TREE` so both sides of a row read the same counter.
# The `contest` rows carry one approved difference (usage name): `scripts/__contest_set_active.sh`
# printed only its own log lines, and every row was captured from it in the class's sandbox
# (`classes/contest/sandbox.sh`) before the deletion. The binary `cms-contest` takes the id (the
# shim drops the verb words), so the class is `verb_arg = no`. The captures are the pre-deletion
# baseline, so `ref` is `-` (a recapture has no shell to run).
# The `contest-create` rows were captured from `scripts/__create_contests.sh` the same way: the
# script's `usage()` printed its own `$0`, so the three rows that print the usage (`create-help`,
# `create-unknown-option`, `create-no-file`) are re-baselined to the command the operator types:
#   old: Usage: <tree>/scripts/__create_contests.sh [OPTIONS]
#   new: Usage: ./cms contest create [OPTIONS]
# (the example lines re-baselined the same way). The `no-yq` / `no-jq` rows run with a PATH holding
# the script's coreutils and the stub `python3` but neither extractor (`CMS_SANDBOX_PATH`).
# The `tool` rows carry the three Makefile helper scripts' answers verbatim (`scripts/__owner_url.sh`,
# `scripts/__admin_container.sh`, `scripts/__resolve_tool.sh`), captured before their deletion in the
# class's sandbox (`classes/tool/sandbox.sh`). `cms-tool` takes the sub-verb first (`cms-tool
# owner-url host`, `cms-tool admin-container`, `cms-tool resolve prisma`), so the class is
# `verb_arg = yes` and the verb column is the sub-verb the row names. The stub `docker` reads the
# scenario's `STUB_DOCKER_*` switches and the `timeout` stub records the probe argv on `STUB_LOG`, so
# a row's `order` is the same list the shell produced.
# The `backup` class's captures come from the `make backup` recipe body itself — the `backup:` target
# is a shell `if docker ps … | grep -q "^cms-monitor$" … elif [ -x scripts/__backup.sh ] … else …`
# block, so its text is copied into the class's sandbox as `ref.sh` (with make's `$$` unescaped to
# `$`, the way make's shell saw it) while the Makefile still held the recipe. `cms-backup` is the
# dispatcher the `backup:` target now runs (`./cms backup`), so the class is `verb_arg = no` and the
# rows carry no arguments. The stub `docker` answers `ps` from `STUB_DOCKER_PS` and `exec` from
# `STUB_DOCKER_CODE`, the stub `scripts/__backup.sh` exits `STUB_SCRIPT_CODE`, and a `no-docker`
# row runs on a PATH with coreutils only, so the box's real docker is never the answer.
# The `status` class's captures come from `scripts/__status.sh` before its deletion, in the class's
# sandbox (`classes/status/sandbox.sh`), where the stub `docker` answers every subcommand from
# `STUB_STATUS_LIST` (`name:service:privileged` entries) and fails `ps -q` on `STUB_STATUS_PS_FAIL=1`;
# `cms-status` takes no verb word, so `verb_arg = no`, and each row's `order` pins the docker argv.
# The `funnel` class's captures come from `scripts/__funnel.sh` before its deletion, in the class's
# sandbox (`classes/funnel/sandbox.sh`), where the stub `tailscale`/`docker`/`openssl` answer from the
# scenario's `STUB_*` switches and log their argv. `cms-funnel` takes the sub-verb first, so the class
# is `verb_arg = no`. Two rows are re-baselined (the script printed its own `$0` as `<tree>/scripts/__funnel.sh`):
#   usage: <tree>/scripts/__funnel.sh passwd <user> [password]  ->  usage: ./cms funnel passwd <user> [password]
#   usage: <tree>/scripts/__funnel.sh [setup|remove|status|passwd <user> [pw]]
#                                                        ->  usage: ./cms funnel [setup|remove|status|passwd <user> [pw]]
# Every other row is the script's bytes verbatim.
# The `tailscale` class's captures come from `scripts/__tailscale_serve.sh` before its deletion, in
# the class's sandbox (`classes/tailscale/sandbox.sh`), where the stub `tailscale`/`sudo`/`make` and
# the tree's stub `./cms` answer from the scenario's `STUB_*` switches and log their argv. `cms-tailscale`
# takes the sub-verb first, so the class is `verb_arg = no`. One row is re-baselined (the script printed
# its own `$0` as `<tree>/scripts/__tailscale_serve.sh`):
#   usage: <tree>/scripts/__tailscale_serve.sh [setup [--hide-ports] [--redeploy]|remove|status]
#                       ->  usage: ./cms tailscale [setup [--hide-ports] [--redeploy]|remove|status]
# The script reads its flags as `cmd_setup`'s own `$2`/`$3` after the dispatch handed over
# `"${2:-}" "${3:-}"`: the hide flag is honoured only at the script's third word (`setup x --hide-ports`)
# and `--redeploy` is never honoured (its `$3` is empty). The rows pin both.
# Every other row is the script's bytes verbatim.
# The `worker` class's captures come from `scripts/__worker_tui.sh` in the class's sandbox
# (`classes/worker/sandbox.sh`) while the script still exists: `cms-worker` answers `list` itself and
# relays `deploy`, `stop` and `attach` (and the interactive TUI on a terminal) to the same script, so
# the relay rows are captured from it and compared with the binary's relayed run. The script is not
# deleted in this leaf, so `ref` stays `scripts/__worker_tui.sh`. The three usage/refusal rows are
# re-baselined like the tailscale ones (the script printed its own `$0` as
# `<tree>/scripts/__worker_tui.sh`):
#   usage: <tree>/scripts/__worker_tui.sh [tui|attach …|deploy …|stop …|list]
#             ->  usage: ./cms worker [tui|attach …|deploy …|stop …|list]
#   interactive TUI needs a terminal — use: <tree>/scripts/__worker_tui.sh deploy|stop|list
#             ->  interactive TUI needs a terminal — use: ./cms worker deploy|stop|list
# A relayed row whose refusal is the script's own (`worker-attach-no-tty`) keeps the script's `$0`,
# which `normalise` folds to `<tree>`, because the binary really does run the script for it.
# The `monitor` class's captures come from `scripts/__monitor.sh` in the class's sandbox
# (`classes/monitor/sandbox.sh`) while the script still exists: `cms-monitor` answers the argument
# surface `getopts "di:h"` refuses before any work (`-h`, an illegal option, `-i` with no interval)
# and relays every valid shape to the same script, so `ref` stays `scripts/__monitor.sh`. Only the
# refusal shapes are captured — a valid invocation would run `check_once` against the host — and
# their `order` stays empty because the stub `docker` is never reached. The usage line and the two
# `getopts` diagnostics are re-baselined to the command the operator types (the script printed its
# own `$0` as `<tree>/scripts/__monitor.sh`):
#   Usage: <tree>/scripts/__monitor.sh [-d] [-i interval]  ->  Usage: ./cms monitor [-d] [-i interval]
#   <tree>/scripts/__monitor.sh: illegal option -- z       ->  ./cms monitor: illegal option -- z
#   <tree>/scripts/__monitor.sh: option requires an argument -- i
#                        ->  ./cms monitor: option requires an argument -- i
# (the same line form for `--help`'s `illegal option -- -`). Every other byte is the script's own.
#
#
# The `offsite` class's captures come from `scripts/__offsite-sync.sh` before its deletion, in the
# class's sandbox (`classes/offsite/sandbox.sh`), where a stub `gpg` (encrypt = a copy carrying the
# source path, decrypt = the source, packets = a symmetric-key packet list), `rsync` and `ssh` answer
# from the scenario's switches and log their argv. `cms-offsite` answers the whole verb
# (`./cms backup offsite [--dry-run] [--apply]`), so `verb_arg = no`. Two rows are re-baselined
# (the script printed its own name):
#   Usage: __offsite-sync.sh <mode>                       ->  Usage: ./cms backup offsite <mode>
#   OFFSITE_ALLOW_PLAINTEXT=1 bash scripts/__offsite-sync.sh --apply
#                                   ->  OFFSITE_ALLOW_PLAINTEXT=1 ./cms backup offsite --apply
# and the per-run `mktemp -d` stage directory folds to `<stage>` in `order` (both sides). Every
# other row is the script's bytes verbatim (the `no-gpg` row runs on a PATH without gpg).
# The `proxy-reload` class's captures come from `scripts/__domain_proxy_reload.sh` before its
# deletion, in the class's sandbox (`classes/proxy-reload/sandbox.sh`), where a stub `docker` answers
# `ps` from `STUB_PROXY_LIST` and `exec` from `STUB_DOCKER_CODE` and the stub `scripts/__domain.sh`
# exits `STUB_DOMAIN_CODE`; both log their argv to `STUB_LOG`. `cms-proxy-reload` answers the whole
# verb (`./cms domain-proxy-reload [--strict]`), so `verb_arg = no`, and every row is the script's
# bytes verbatim. No row reaches a real daemon, a real nginx or a real front.
# The `contest-dns` class's captures come from `scripts/__contest_dns_refresh.sh` before its
# deletion, in the class's sandbox (`classes/contest-dns/sandbox.sh`), where a stub `docker` answers
# `ps` from `STUB_NGINX_LIST`, `inspect` with `healthy`, `exec` from `STUB_DOCKER_CODE` and
# `compose version` from `STUB_COMPOSE_OK`, and a stub `docker-compose` answers the legacy fallback;
# both log their argv to `STUB_LOG` and the tree carries the compose files the flags are read from
# (`no-compose-files` drops both). `cms-contest-dns` answers the whole verb (`./cms contest-dns
# [--mode restart|reload|none]`), so `verb_arg = no`. One row is re-baselined (the script printed its
# own `$0` as `<tree>/scripts/__contest_dns_refresh.sh`):
#   Usage: <tree>/scripts/__contest_dns_refresh.sh [--mode restart|reload|none]
#                ->  Usage: ./cms contest-dns [--mode restart|reload|none]
# Every other row is the script's bytes verbatim. No row reaches a real daemon, a real nginx or a
# real compose project.
# The `certbot-status` class's captures come from `scripts/__certbot_status.sh` before its
# deletion, in the class's sandbox (`classes/certbot-status/sandbox.sh`), where a stub `docker`
# answers `ps` from `STUB_CERTBOT_LIST` and logs its argv to `STUB_LOG`, and the tree carries the
# `.env`, the `config/letsencrypt/certbot-status` line and the `config/letsencrypt/live/<domain>`
# directory each row's shape asks for. `cms-certbot-status` answers the whole verb
# (`./cms certbot-status`), so `verb_arg = no`, and every row is the script's bytes verbatim (the
# script printed no `$0`). No row reaches a real daemon or a real certbot.
#
# Row columns: `leaf  row  verb  env  ref  binary_args`. `ref` is the shell shape the answer was taken
# from; a capture is never taken by running the binary under test, which is the thing those captures
# are the approved baseline for. `binary_args` is appended to the ref in a capture and to the binary
# in a check, so a row's two runs see the same arguments. `env` is the tree the row runs in: `none` is
# the repo root, `no-env` a throwaway tree with the scripts but no `.env`, and `stub-<scenario>`
# whatever `classes/<class>/sandbox.sh <scenario>` builds (it prints the tree as `TREE` and the
# scenario's stub switches as `NAME=value`); a class with no sandbox answers `env=none` rows only.
#
# `--leaf <id>` narrows either mode to one leaf's rows.
set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../.."
readonly CLASSES="$HERE/classes.tsv"

fail() {
  echo "class: $1" >&2
  exit 2
}

class=""
label=""
bin=""
captures=""
cases=""
verb_arg="yes"
workdir=""
tree=""
SCENARIO_STUB_RUNNING=""
SCENARIO_STUB_PSQL=""
SCENARIO_STUB_LOG=""
SCENARIO_STUB_CONFIRM=""
SCENARIO_STUB_FAIL_TARGET=""
SCENARIO_STUB_DIR=""
SCENARIO_STUB_CODE=""
SCENARIO_STUB_SYNC_CODE=""
SCENARIO_STUB_OLD_LAYOUT=""
SCENARIO_STUB_PS=""
SCENARIO_SANDBOX_HOME=""
SCENARIO_SANDBOX_PATH=""
NO_BUN_GUARD=""
# The `contest` sandbox's switches: the stub `docker` answers the probes from them, and the
# `STUB_LOG` path is where it records every call's argv.
SCENARIO_STUB_BOUND=""
SCENARIO_STUB_COUNT=""
SCENARIO_STUB_ACTIVE=""
SCENARIO_STUB_TABLE=""
SCENARIO_STUB_SERVICES=""
# The `tool` class's switches: the stub `docker`'s `ps` list and the container-side answers to
# `test -f` / `command -v X` / a probe's `--version`, the `CMS_ADMIN_CONTAINER` override, and the
# tree PATH a row runs with instead of `$tree/bin:$PATH`.
SCENARIO_STUB_DOCKER_PS=""
SCENARIO_STUB_DOCKER_FILES=""
SCENARIO_STUB_DOCKER_TOOLS=""
SCENARIO_STUB_DOCKER_PROBES=""
SCENARIO_STUB_ADMIN_CONTAINER=""
SCENARIO_STUB_PATH=""
# The `backup` class's switches: the stub `docker`'s `ps` list and `exec` exit code, and the stub
# host script's exit code (`STUB_DOCKER_CODE` / `STUB_SCRIPT_CODE`); `STUB_ENV` carries the row's
# `BACKUP_HOST_DIR` override.
SCENARIO_STUB_DOCKER_CODE=""
SCENARIO_STUB_SCRIPT_CODE=""
# The `status` class's switches: the stub `docker`'s container list (`name:service:privileged`,
# comma separated) and whether `ps -q` fails, so the host-privilege row can be driven to UNKNOWN.
SCENARIO_STUB_STATUS_LIST=""
SCENARIO_STUB_STATUS_PS_FAIL=""
# The `funnel` class's switches: the stub `tailscale`'s status JSON, serve-status text and the port
# whose funnel call fails; the stub `docker`'s rendered config file, htpasswd answer and exit code;
# the stub `openssl`'s blank-answer flag; and the container override `status` reads.
SCENARIO_STUB_TAILSCALE_JSON=""
SCENARIO_STUB_SERVE_STATUS=""
SCENARIO_STUB_FUNNEL_FAIL_ON=""
SCENARIO_STUB_PROXY_CONTAINER=""
SCENARIO_STUB_OPENSSL_BLANK=""
SCENARIO_STUB_DOCKER_CONFIG=""
SCENARIO_STUB_DOCKER_HTPASSWD=""
# The `tailscale` class's switches: the stub tailscale's status JSON, probe exit code, serve-status
# text and exit code and the `serve --bg` port that fails; the stub sudo's `sudo tailscale` exit
# code; the stub `./cms`'s exit code and the stub `make`'s two exit codes; and the row's
# `TS_DRY_RUN` value.
SCENARIO_STUB_TAILSCALE_STATUS=""
SCENARIO_STUB_SERVE_STATUS_CODE=""
SCENARIO_STUB_TAILSCALE_FAIL_ON=""
SCENARIO_STUB_SUDO_TAILSCALE_CODE=""
SCENARIO_STUB_CMS_SYNC_CODE=""
SCENARIO_STUB_MAKE_OVERRIDE_CODE=""
SCENARIO_STUB_MAKE_PLAIN_CODE=""
SCENARIO_STUB_TS_DRY_RUN=""
# The `worker` class's switches: the stub docker's per-container state (`<shard>=<state>`, comma
# separated) and health word (`<shard>=<health>`), so the status cell of each shard is scripted.
SCENARIO_STUB_WORKER_STATES=""
SCENARIO_STUB_WORKER_HEALTH=""
# The `proxy-reload` class's switches: the stub `docker`'s `ps` answer (`up` prints
# `grader-nginx-proxy`, `none` prints nothing) and the exit codes of the stub `scripts/__domain.sh`
# and of `docker exec` (the reload).
SCENARIO_STUB_PROXY_LIST=""
SCENARIO_STUB_DOMAIN_CODE=""
# The `contest-dns` class's switches: the stub `docker`'s `ps` list, whether `docker compose version`
# succeeds and the stub `docker exec` exit code.
SCENARIO_STUB_NGINX_LIST=""
SCENARIO_STUB_COMPOSE_OK=""
# The `certbot-status` class's switch: the stub `docker`'s `ps` list, the question whether the
# domain stack's certbot container is up.
SCENARIO_STUB_CERTBOT_LIST=""
# A `tool`-class scenario's extra environment as `NAME=value` assignments (space-separated), e.g.
# the inherited value a `.env` has to win over.
SCENARIO_STUB_ENV=""

cleanup() {
  [[ -z "$workdir" ]] || rm -rf "$workdir"
  [[ -z "$tree" ]] || rm -rf "$tree"
}
trap cleanup EXIT

# The class row holds everything the engine needs; a name absent from the table is a typo, never a guess
# at a path.
load_class() {
  local name="$1" found=0 c exe d take
  while IFS=$'\t' read -r c _ exe d take; do
    [[ "$c" == "$name" ]] || continue
    found=1
    cases="$HERE/${d}-cases.tsv"
    captures="$HERE/$d"
    label="$d"
    verb_arg="${take:-yes}"
    break
  done < <(tail -n +2 "$CLASSES")
  [[ "$found" -eq 1 ]] || fail "unknown class: $name"
  [[ -f "$cases" ]] || fail "no rows of class $name: $cases"
  bin="${CMS_CLASS_BIN:-$exe}"
  case "$bin" in
    /*) ;;
    *) bin="$ROOT/$bin" ;;
  esac
}

rows() {
  local leaf="${1:-}"
  awk -F'\t' -v leaf="$leaf" 'NR > 1 && (leaf == "" || $1 == leaf) { print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 }' "$cases"
}

# A throwaway tree with the scripts that still exist copied in, but never a `.env`.
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib"
  cp "$ROOT/scripts/__apply_sql.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

# The class's own sandbox script is the only place that knows what its scenarios put in the tree; it
# prints one NAME=value per line, TREE first, and the engine reads those back so the row sees the
# scenario's switches and not a default.
make_sandbox() {
  local scenario="$1" script key value
  script="$HERE/classes/$class/sandbox.sh"
  [[ -f "$script" ]] || fail "class $class has no sandbox: $script"
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) tree="$value" ;;
      STUB_RUNNING) SCENARIO_STUB_RUNNING="$value" ;;
      STUB_PSQL) SCENARIO_STUB_PSQL="$value" ;;
      STUB_LOG) SCENARIO_STUB_LOG="$value" ;;
      STUB_CONFIRM) SCENARIO_STUB_CONFIRM="$value" ;;
      STUB_FAIL_TARGET) SCENARIO_STUB_FAIL_TARGET="$value" ;;
      CMS_STUB_DIR) SCENARIO_STUB_DIR="$value" ;;
      STUB_CODE) SCENARIO_STUB_CODE="$value" ;;
      STUB_SYNC_CODE) SCENARIO_STUB_SYNC_CODE="$value" ;;
      STUB_OLD_LAYOUT) SCENARIO_STUB_OLD_LAYOUT="$value" ;;
      STUB_PS) SCENARIO_STUB_PS="$value" ;;
      STUB_BOUND) SCENARIO_STUB_BOUND="$value" ;;
      STUB_COUNT) SCENARIO_STUB_COUNT="$value" ;;
      STUB_ACTIVE) SCENARIO_STUB_ACTIVE="$value" ;;
      STUB_TABLE) SCENARIO_STUB_TABLE="$value" ;;
      STUB_SERVICES) SCENARIO_STUB_SERVICES="$value" ;;
      STUB_DOCKER_PS) SCENARIO_STUB_DOCKER_PS="$value" ;;
      STUB_DOCKER_FILES) SCENARIO_STUB_DOCKER_FILES="$value" ;;
      STUB_DOCKER_TOOLS) SCENARIO_STUB_DOCKER_TOOLS="$value" ;;
      STUB_DOCKER_PROBES) SCENARIO_STUB_DOCKER_PROBES="$value" ;;
      STUB_ADMIN_CONTAINER) SCENARIO_STUB_ADMIN_CONTAINER="$value" ;;
      CMS_SANDBOX_STUB_PATH) SCENARIO_STUB_PATH="$value" ;;
      STUB_DOCKER_CODE) SCENARIO_STUB_DOCKER_CODE="$value" ;;
      STUB_SCRIPT_CODE) SCENARIO_STUB_SCRIPT_CODE="$value" ;;
      STUB_ENV) SCENARIO_STUB_ENV="$value" ;;
      STUB_STATUS_LIST) SCENARIO_STUB_STATUS_LIST="$value" ;;
      STUB_STATUS_PS_FAIL) SCENARIO_STUB_STATUS_PS_FAIL="$value" ;;
      STUB_TAILSCALE_JSON) SCENARIO_STUB_TAILSCALE_JSON="$value" ;;
      STUB_SERVE_STATUS) SCENARIO_STUB_SERVE_STATUS="$value" ;;
      STUB_FUNNEL_FAIL_ON) SCENARIO_STUB_FUNNEL_FAIL_ON="$value" ;;
      STUB_PROXY_CONTAINER) SCENARIO_STUB_PROXY_CONTAINER="$value" ;;
      STUB_OPENSSL_BLANK) SCENARIO_STUB_OPENSSL_BLANK="$value" ;;
      STUB_DOCKER_CONFIG) SCENARIO_STUB_DOCKER_CONFIG="$value" ;;
      STUB_DOCKER_HTPASSWD) SCENARIO_STUB_DOCKER_HTPASSWD="$value" ;;
      STUB_TAILSCALE_STATUS) SCENARIO_STUB_TAILSCALE_STATUS="$value" ;;
      STUB_SERVE_STATUS_CODE) SCENARIO_STUB_SERVE_STATUS_CODE="$value" ;;
      STUB_TAILSCALE_FAIL_ON) SCENARIO_STUB_TAILSCALE_FAIL_ON="$value" ;;
      STUB_SUDO_TAILSCALE_CODE) SCENARIO_STUB_SUDO_TAILSCALE_CODE="$value" ;;
      STUB_CMS_SYNC_CODE) SCENARIO_STUB_CMS_SYNC_CODE="$value" ;;
      STUB_MAKE_OVERRIDE_CODE) SCENARIO_STUB_MAKE_OVERRIDE_CODE="$value" ;;
      STUB_MAKE_PLAIN_CODE) SCENARIO_STUB_MAKE_PLAIN_CODE="$value" ;;
      STUB_TS_DRY_RUN) SCENARIO_STUB_TS_DRY_RUN="$value" ;;
      STUB_WORKER_STATES) SCENARIO_STUB_WORKER_STATES="$value" ;;
      STUB_WORKER_HEALTH) SCENARIO_STUB_WORKER_HEALTH="$value" ;;
      STUB_PROXY_LIST) SCENARIO_STUB_PROXY_LIST="$value" ;;
      STUB_DOMAIN_CODE) SCENARIO_STUB_DOMAIN_CODE="$value" ;;
      STUB_NGINX_LIST) SCENARIO_STUB_NGINX_LIST="$value" ;;
      STUB_COMPOSE_OK) SCENARIO_STUB_COMPOSE_OK="$value" ;;
      STUB_CERTBOT_LIST) SCENARIO_STUB_CERTBOT_LIST="$value" ;;
      CMS_SANDBOX_HOME) SCENARIO_SANDBOX_HOME="$value" ;;
      # A sandbox that prints CMS_SANDBOX_PATH runs the row with exactly that PATH instead of the
      # tree's `bin` first on the caller's PATH: a row that asks what happens with no `openssl`
      # reachable has to lose the caller's `/usr/bin` as well as the tree's stub.
      CMS_SANDBOX_PATH) SCENARIO_SANDBOX_PATH="$value" ;;
      # A sandbox that has a stub `bun` on PATH prints this so the row's HOME is pinned at the
      # tree's empty directory and BUN_INSTALL is unset: the box's own `~/.bun/bin/bun` must not be
      # the candidate the shell or the binary resolves. Any value arms it.
      CMS_SANDBOX_NO_BUN) [[ -z "$value" ]] || NO_BUN_GUARD="$value" ;;
      *) fail "sandbox $class printed an unknown name: $key" ;;
    esac
  done < <(bash "$script" "$scenario")
  [[ -n "$tree" && -d "$tree" ]] || fail "sandbox $class built no tree for $scenario"
}

# Every scenario's switches are cleared before the next row reads its own, so a switch one sandbox
# prints (a stub's exit code, a pinned HOME) never leaks into a row whose sandbox does not print it.
reset_switches() {
  SCENARIO_STUB_RUNNING=""
  SCENARIO_STUB_PSQL=""
  SCENARIO_STUB_LOG=""
  SCENARIO_STUB_CONFIRM=""
  SCENARIO_STUB_FAIL_TARGET=""
  SCENARIO_STUB_DIR=""
  SCENARIO_STUB_CODE=""
  SCENARIO_STUB_SYNC_CODE=""
  SCENARIO_STUB_OLD_LAYOUT=""
  SCENARIO_STUB_PS=""
  SCENARIO_SANDBOX_HOME=""
  SCENARIO_SANDBOX_PATH=""
  NO_BUN_GUARD=""
  SCENARIO_STUB_BOUND=""
  SCENARIO_STUB_COUNT=""
  SCENARIO_STUB_ACTIVE=""
  SCENARIO_STUB_TABLE=""
  SCENARIO_STUB_SERVICES=""
  SCENARIO_STUB_DOCKER_PS=""
  SCENARIO_STUB_DOCKER_FILES=""
  SCENARIO_STUB_DOCKER_TOOLS=""
  SCENARIO_STUB_DOCKER_PROBES=""
  SCENARIO_STUB_ADMIN_CONTAINER=""
  SCENARIO_STUB_PATH=""
  SCENARIO_STUB_DOCKER_CODE=""
  SCENARIO_STUB_SCRIPT_CODE=""
  SCENARIO_STUB_ENV=""
  SCENARIO_STUB_STATUS_LIST=""
  SCENARIO_STUB_STATUS_PS_FAIL=""
  SCENARIO_STUB_TAILSCALE_JSON=""
  SCENARIO_STUB_SERVE_STATUS=""
  SCENARIO_STUB_FUNNEL_FAIL_ON=""
  SCENARIO_STUB_PROXY_CONTAINER=""
  SCENARIO_STUB_OPENSSL_BLANK=""
  SCENARIO_STUB_DOCKER_CONFIG=""
  SCENARIO_STUB_DOCKER_HTPASSWD=""
  SCENARIO_STUB_TAILSCALE_STATUS=""
  SCENARIO_STUB_SERVE_STATUS_CODE=""
  SCENARIO_STUB_TAILSCALE_FAIL_ON=""
  SCENARIO_STUB_SUDO_TAILSCALE_CODE=""
  SCENARIO_STUB_CMS_SYNC_CODE=""
  SCENARIO_STUB_MAKE_OVERRIDE_CODE=""
  SCENARIO_STUB_MAKE_PLAIN_CODE=""
  SCENARIO_STUB_TS_DRY_RUN=""
  SCENARIO_STUB_WORKER_STATES=""
  SCENARIO_STUB_WORKER_HEALTH=""
  SCENARIO_STUB_PROXY_LIST=""
  SCENARIO_STUB_DOMAIN_CODE=""
  SCENARIO_STUB_NGINX_LIST=""
  SCENARIO_STUB_COMPOSE_OK=""
  SCENARIO_STUB_CERTBOT_LIST=""
}

pick_where() {
  reset_switches
  case "$1" in
    none) where="$ROOT" ;;
    no-env) make_tree; where="$tree" ;;
    stub-*) make_sandbox "${1#stub-}"; where="$tree" ;;
    *) fail "unknown env: $1" ;;
  esac
}

# A `stub-tty-*` row is driven through a pseudo-terminal with its answer on stdin, so both streams end
# up in one file, exactly as the destructive harness does.
run_cmd() {
  local env="$1" cmd="$2" answer=""
  case "$env" in
    stub-tty-yes) answer="yes" ;;
    stub-tty-no) answer="no" ;;
    stub-tty-empty) answer="" ;;
  esac
  local code=0
  if [[ "$env" == stub-tty-* ]]; then
    printf '%s\n' "$answer" | script -qec "$cmd" /dev/null >"$workdir/stdout" 2>&1 || code=$?
    : >"$workdir/stderr"
  else
    bash -c "$cmd" >"$workdir/stdout" 2>"$workdir/stderr" || code=$?
  fi
  return "$code"
}

# Both modes speak the same environment contract into the command string: the sandbox's stubs on PATH,
# the scenario's switches as variables, and the repo root pinned for the binary.
row_command() {
  local where="$1" target="$2" home_set="" bun_guard="" path_value
  local admin_set="" env_set=""
  # A `tool`-class scenario's extra environment: each `NAME=value` becomes an assignment in front
  # of the row's own variables (used for the inherited value a `.env` has to win over).
  local pair
  for pair in $SCENARIO_STUB_ENV; do
    env_set+="$pair "
  done
  # A `tool` row whose scenario sets `CMS_ADMIN_CONTAINER` gets the override in its environment.
  [[ -z "$SCENARIO_STUB_ADMIN_CONTAINER" ]] || admin_set="CMS_ADMIN_CONTAINER='$SCENARIO_STUB_ADMIN_CONTAINER' "
  # The scenario's own PATH wins whole: the tree's `bin` first is the default only. A `tool` row's
  # scenario names a tree PATH (its `minbin` + `bin`) so the box's own runners are never the answer.
  if [[ -n "$SCENARIO_STUB_PATH" ]]; then path_value="$SCENARIO_STUB_PATH"; elif [[ -n "$SCENARIO_SANDBOX_PATH" ]]; then path_value="$SCENARIO_SANDBOX_PATH"; else path_value="$where/bin:$PATH"; fi
  # A row whose answer depends on which `bun` is resolved runs with the real installs cleared, so
  # the sandbox stub is the only candidate; BUN_INSTALL is unset rather than emptied because the
  # script tests `${BUN_INSTALL:+...}`, which an empty value passes.
  [[ -z "$NO_BUN_GUARD" ]] || bun_guard="env -u BUN_INSTALL HOME='$where/empty-home' "
  # A sandbox that prints CMS_SANDBOX_HOME pins HOME there (and unsets BUN_INSTALL) for the row, so a
  # lookup of `$BUN_INSTALL/bin/bun` or `~/.bun/bin/bun` finds nothing on a box where bun is installed.
  [[ -z "$SCENARIO_SANDBOX_HOME" ]] || home_set="env -u BUN_INSTALL HOME='$SCENARIO_SANDBOX_HOME' "
  printf "cd '%s' && %s%s%s%sPATH='%s' STUB_RUNNING='%s' STUB_PSQL='%s' STUB_LOG='%s' STUB_FAIL_TARGET='%s' CONFIRM_DB_MIGRATE='%s' CMS_STUB_DIR='%s' STUB_CODE='%s' STUB_SYNC_CODE='%s' STUB_OLD_LAYOUT='%s' STUB_PS='%s' STUB_BOUND='%s' STUB_COUNT='%s' STUB_ACTIVE='%s' STUB_TABLE='%s' STUB_SERVICES='%s' STUB_DOCKER_PS='%s' STUB_DOCKER_FILES='%s' STUB_DOCKER_TOOLS='%s' STUB_DOCKER_PROBES='%s' STUB_DOCKER_CODE='%s' STUB_SCRIPT_CODE='%s' STUB_STATUS_LIST='%s' STUB_STATUS_PS_FAIL='%s' STUB_TAILSCALE_JSON='%s' STUB_SERVE_STATUS='%s' STUB_FUNNEL_FAIL_ON='%s' STUB_OPENSSL_BLANK='%s' STUB_DOCKER_CONFIG='%s' STUB_DOCKER_HTPASSWD='%s' FUNNEL_PROXY_CONTAINER='%s' STUB_TAILSCALE_STATUS='%s' STUB_SERVE_STATUS_CODE='%s' STUB_TAILSCALE_FAIL_ON='%s' STUB_SUDO_TAILSCALE_CODE='%s' STUB_CMS_SYNC_CODE='%s' STUB_MAKE_OVERRIDE_CODE='%s' STUB_MAKE_PLAIN_CODE='%s' TS_DRY_RUN='%s' STUB_WORKER_STATES='%s' STUB_WORKER_HEALTH='%s' STUB_PROXY_LIST='%s' STUB_DOMAIN_CODE='%s' STUB_NGINX_LIST='%s' STUB_COMPOSE_OK='%s' STUB_CERTBOT_LIST='%s' %s" \
    "$where" "$bun_guard" "$home_set" "$admin_set" "$env_set" "$path_value" "$SCENARIO_STUB_RUNNING" "$SCENARIO_STUB_PSQL" "$SCENARIO_STUB_LOG" \
    "$SCENARIO_STUB_FAIL_TARGET" "$SCENARIO_STUB_CONFIRM" "$SCENARIO_STUB_DIR" "$SCENARIO_STUB_CODE" \
    "$SCENARIO_STUB_SYNC_CODE" "$SCENARIO_STUB_OLD_LAYOUT" "$SCENARIO_STUB_PS" "$SCENARIO_STUB_BOUND" \
    "$SCENARIO_STUB_COUNT" "$SCENARIO_STUB_ACTIVE" "$SCENARIO_STUB_TABLE" "$SCENARIO_STUB_SERVICES" "$SCENARIO_STUB_DOCKER_PS" "$SCENARIO_STUB_DOCKER_FILES" "$SCENARIO_STUB_DOCKER_TOOLS" "$SCENARIO_STUB_DOCKER_PROBES" "$SCENARIO_STUB_DOCKER_CODE" "$SCENARIO_STUB_SCRIPT_CODE" "$SCENARIO_STUB_STATUS_LIST" "$SCENARIO_STUB_STATUS_PS_FAIL" "$SCENARIO_STUB_TAILSCALE_JSON" "$SCENARIO_STUB_SERVE_STATUS" "$SCENARIO_STUB_FUNNEL_FAIL_ON" "$SCENARIO_STUB_OPENSSL_BLANK" "$SCENARIO_STUB_DOCKER_CONFIG" "$SCENARIO_STUB_DOCKER_HTPASSWD" "$SCENARIO_STUB_PROXY_CONTAINER" \
    "$SCENARIO_STUB_TAILSCALE_STATUS" "$SCENARIO_STUB_SERVE_STATUS_CODE" "$SCENARIO_STUB_TAILSCALE_FAIL_ON" \
    "$SCENARIO_STUB_SUDO_TAILSCALE_CODE" "$SCENARIO_STUB_CMS_SYNC_CODE" "$SCENARIO_STUB_MAKE_OVERRIDE_CODE" \
    "$SCENARIO_STUB_MAKE_PLAIN_CODE" "$SCENARIO_STUB_TS_DRY_RUN" "$SCENARIO_STUB_WORKER_STATES" "$SCENARIO_STUB_WORKER_HEALTH" "$SCENARIO_STUB_PROXY_LIST" "$SCENARIO_STUB_DOMAIN_CODE" "$SCENARIO_STUB_NGINX_LIST" "$SCENARIO_STUB_COMPOSE_OK" "$SCENARIO_STUB_CERTBOT_LIST" "$target"
}

normalise() {
  # `<stage>` is the per-run `mktemp -d "${TMPDIR:-/tmp}/cms-offsite.XXXXXX"` directory: its random
  # suffix differs every run on both sides, so both fold to one form.
  sed -e "s#$where#<tree>#g" -e 's#/tmp/cms-offsite\.[A-Za-z0-9]\{6\}#<stage>#g' "$1"
}

write_order() {
  if [[ -n "$SCENARIO_STUB_LOG" && -f "$SCENARIO_STUB_LOG" ]]; then normalise "$SCENARIO_STUB_LOG" >"$1"; else : >"$1"; fi
}

capture_leaf() {
  local leaf="$1" row verb2 env ref args code
  while IFS=$'\t' read -r row verb2 env ref args; do
    local argv
    read -r -a argv <<<"${args:-}"
    mkdir -p "$captures/$row"
    # A row whose `ref` is `-` has no shell run to take its answer from: the answer comes from the
    # entry's own source (`admin-panel/src/cli/panel.ts` / `main.ts`, which need node_modules to
    # run), so its capture is a recorded baseline and a recapture leaves it where it is.
    if [[ "$ref" == "-" || "$ref" == "cms" ]]; then
      printf '%s: %s kept (no shell reference)\n' "$label" "$row"
      continue
    fi
    pick_where "$env"
    workdir="$(mktemp -d)"
    set +e
    run_cmd "$env" "$(row_command "$where" "bash '$where/$ref' ${argv[*]}")"
    code=$?
    set -e
    normalise "$workdir/stdout" >"$captures/$row/stdout"
    normalise "$workdir/stderr" >"$captures/$row/stderr"
    write_order "$captures/$row/order"
    rm -rf "$workdir"
    workdir=""
    [[ -z "$tree" ]] || rm -rf "$tree"
    tree=""
    printf '%s\n' "$code" >"$captures/$row/exit"
    printf '%s: captured %s from the shell (exit %s)\n' "$label" "$row" "$code"
  done < <(rows "$leaf")
}

check_row() {
  local row="$1" verb2="$2" env="$3" args="${4:-}" argv code failed=0 where
  read -r -a argv <<<"$args"
  workdir="$(mktemp -d)"
  pick_where "$env"
  set +e
  local word=""
  [[ "$verb_arg" != "yes" ]] || word="'$verb2' "
  run_cmd "$env" "$(row_command "$where" "CMS_REPO_ROOT='$where' '$bin' ${word}${argv[*]}")"
  code=$?
  set -e
  normalise "$workdir/stdout" >"$workdir/stdout.n"
  normalise "$workdir/stderr" >"$workdir/stderr.n"
  write_order "$workdir/order.n"
  if ! cmp -s "$captures/$row/order" "$workdir/order.n"; then
    echo "DIFF $row: order differs"
    diff -u "$captures/$row/order" "$workdir/order.n" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$captures/$row/stdout" "$workdir/stdout.n"; then
    echo "DIFF $row: stdout differs"
    diff -u "$captures/$row/stdout" "$workdir/stdout" | head -20 || true
    failed=1
  fi
  if ! cmp -s "$captures/$row/stderr" "$workdir/stderr.n"; then
    echo "DIFF $row: stderr differs"
    diff -u "$captures/$row/stderr" "$workdir/stderr" | head -20 || true
    failed=1
  fi
  if [[ "$code" != "$(cat "$captures/$row/exit")" ]]; then
    echo "DIFF $row: exit $code, captured $(cat "$captures/$row/exit")"
    failed=1
  fi
  rm -rf "$workdir"
  [[ -z "$tree" ]] || rm -rf "$tree"
  workdir=""
  tree=""
  [[ "$failed" -eq 0 ]] && printf '%s: %s equal\n' "$label" "$row"
  return "$failed"
}

check_leaf() {
  local leaf="$1" row verb2 env ref args total=0 failed=0
  [[ -x "$bin" ]] || fail "not built: $bin"
  while IFS=$'\t' read -r row verb2 env ref args; do
    total=$((total + 1))
    check_row "$row" "$verb2" "$env" "$args" || failed=1
  done < <(rows "$leaf")
  [[ "$total" -gt 0 ]] || fail "no rows in $cases"
  [[ "$failed" -eq 0 ]] && printf '%s: %s row(s) equal\n' "$label" "$total"
  return "$failed"
}

main() {
  local mode="${1:-}" leaf=""
  shift || true
  while [[ "$#" -gt 0 ]]; do
    case "$1" in
      --class) class="${2:-}"; shift 2 ;;
      --leaf) leaf="${2:-}"; shift 2 ;;
      *) fail "usage: class.sh capture|check --class <name> [--leaf <id>]" ;;
    esac
  done
  [[ -n "$class" ]] || fail "usage: class.sh capture|check --class <name> [--leaf <id>]"
  load_class "$class"
  case "$mode" in
    capture) capture_leaf "$leaf" ;;
    check) check_leaf "$leaf" ;;
    *) fail "usage: class.sh capture|check --class <name> [--leaf <id>]" ;;
  esac
}

main "$@"
