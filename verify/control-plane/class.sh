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
# The `config` captures carry no approved difference: `scripts/__config_sync.sh` prints only its own log
# lines, so every row of that class is the script's bytes verbatim. Its rows run in the class's sandbox
# trees (`classes/config/sandbox.sh`, scenario `dry-run`) and the stub `openssl` there is driven by
# `CMS_STUB_DIR`, which the sandbox prints beside `TREE` so both sides of a row read the same counter.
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
      *) fail "sandbox $class printed an unknown name: $key" ;;
    esac
  done < <(bash "$script" "$scenario")
  [[ -n "$tree" && -d "$tree" ]] || fail "sandbox $class built no tree for $scenario"
}

pick_where() {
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
  local where="$1" target="$2"
  printf "cd '%s' && PATH='%s/bin:$PATH' STUB_RUNNING='%s' STUB_PSQL='%s' STUB_LOG='%s' STUB_FAIL_TARGET='%s' CONFIRM_DB_MIGRATE='%s' CMS_STUB_DIR='%s' %s" \
    "$where" "$where" "$SCENARIO_STUB_RUNNING" "$SCENARIO_STUB_PSQL" "$SCENARIO_STUB_LOG" \
    "$SCENARIO_STUB_FAIL_TARGET" "$SCENARIO_STUB_CONFIRM" "$SCENARIO_STUB_DIR" "$target"
}

normalise() {
  sed "s#$where#<tree>#g" "$1"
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
