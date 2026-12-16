#!/usr/bin/env bash
# tests/test_backup_rust.sh — pin the `make backup` dispatcher, now Rust (`cms-backup`):
# `./cms backup` runs the backup through a running `cms-monitor` container (`docker exec`),
# otherwise the repo's `scripts/__backup.sh` directly under `BACKUP_HOST_DIR` (default
# `<repo>/backups`), otherwise the recipe's refusal, exit 1. WHY sandbox trees: a real backup dumps
# the database, so every row runs with a stub docker and a stub script, and the shim row runs in a
# throwaway tree with the debug build linked where `./cms` resolves it.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly BACKUP_BIN="${REPO_ROOT}/backend/target/debug/cms-backup"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/backup/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/backup-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/backup-class"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$BACKUP_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$BACKUP_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-backup ) || exit 1
  [[ -x "$BACKUP_BIN" ]] || { printf 'FAIL: %s was not built\n' "$BACKUP_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads
# them. `STUB_ENV` may hold space-separated NAME=value assignments (the row's own overrides).
sandbox_env() {
  local scenario="$1" line key value
  ROW_TREE=""
  ROW_PATH=""
  ROW_EXTRA=()
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG|STUB_DOCKER_PS|STUB_DOCKER_CODE|STUB_SCRIPT_CODE) ROW_EXTRA+=("$key=$value") ;;
      STUB_ENV)
        for line in $value; do ROW_EXTRA+=("$line"); done
        ;;
      CMS_SANDBOX_STUB_PATH) ROW_PATH="$value" ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
  [[ -n "$ROW_PATH" ]] || ROW_PATH="$ROW_TREE/bin:$PATH"
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" code failed=0
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" STUB_LOG="$ROW_TREE/order" \
      "${ROW_EXTRA[@]}" "$BACKUP_BIN"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  if [[ -f "$ROW_TREE/order" ]]; then sed -e "s#$ROW_TREE#<tree>#g" "$ROW_TREE/order" >"$SB/order.n"; else : >"$SB/order.n"; fi
  cmp -s "$CAPTURES/$name/order" "$SB/order.n" || { no "$name: order differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "$name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "$name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "$name: exit $code, stdout, stderr and order equal the shell's"
}

# The shim: a throwaway tree holding a copy of `./cms` with the repo's debug build linked where the
# shim resolves it, so `./cms backup` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" code failed=0
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env PATH="$ROW_TREE/bin:$PATH" STUB_LOG="$ROW_TREE/order" "${ROW_EXTRA[@]}" ./cms backup
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stdout" >"$SB/stdout.n"
  sed -e "s#$ROW_TREE#<tree>#g" "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms backup answers like the shell (exit $code)"
}

ensure_binary

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ _; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}"
done <"$CASES"

printf '\nthe ./cms shim routes bare backup to the Rust dispatcher\n'
check_shim backup-monitor monitor
check_shim backup-script no-monitor-script
check_shim backup-no-script no-monitor-no-script

printf '\nthe Makefile backup target now runs ./cms backup\n'
if grep -qE '^backup:$' "${REPO_ROOT}/Makefile" && grep -qE '^[[:space:]]+@\./cms backup$' "${REPO_ROOT}/Makefile" \
   && ! grep -q 'docker exec cms-monitor' "${REPO_ROOT}/Makefile"; then
  ok "Makefile backup: recipe is one ./cms backup line"
else
  no "Makefile backup: the recipe no longer delegates to ./cms backup"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
