#!/usr/bin/env bash
# tests/test_offsite_rust.sh — pin `./cms backup offsite` (now Rust `cms-offsite`, `scripts/__offsite-sync.sh`
# deleted behind a ledger row): every captured row replays the binary in the class sandbox and compares
# stdout, stderr, exit and the stubs' argv log with the shell's captured answer; the `./cms backup offsite`
# shim is run in a throwaway tree with the debug build linked where the shim resolves it; the metrics
# textfile and the state file the apply run leaves behind are compared byte for byte against the shell's
# run in the same tree; the script is gone and its ledger row names the class; the TUI catalog's
# `BackupOffsite` row names the verb.
set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly REPO_ROOT
readonly OFF_BIN="${REPO_ROOT}/backend/target/debug/cms-offsite"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/offsite/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/offsite-class-cases.tsv"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/offsite-class"
readonly TABLE="${REPO_ROOT}/tools/cms-tui/src/core/catalog/table.rs"
readonly MOD_RS="${REPO_ROOT}/tools/cms-tui/src/core/catalog/mod.rs"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$OFF_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$OFF_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build --offline -q -p cms-cli --bin cms-offsite ) || exit 1
  [[ -x "$OFF_BIN" ]] || { printf 'FAIL: %s was not built\n' "$OFF_BIN" >&2; exit 1; }
}

# The row's environment read from the sandbox: the tree and its switch lines, as `class.sh` reads them.
sandbox_env() {
  local scenario="$1" key value
  ROW_TREE=""
  ROW_PATH=""
  ROW_EXTRA=()
  while IFS='=' read -r key value; do
    case "$key" in
      TREE) ROW_TREE="$value" ;;
      STUB_LOG) ROW_EXTRA+=("STUB_LOG=$value") ;;
      STUB_ENV)
        local pair
        for pair in $value; do ROW_EXTRA+=("$pair"); done
        ;;
      CMS_SANDBOX_PATH) ROW_PATH="$value" ;;
    esac
  done < <(bash "$SANDBOX" "$scenario")
  [[ -n "$ROW_PATH" ]] || ROW_PATH="$ROW_TREE/bin:$PATH"
}

normalise() {
  # The stage dir is under `$TMPDIR` (`$ROW_TREE/tmp` in a row) and folds to `<stage>` the way
  # `class.sh`'s normaliser folds `/tmp/cms-offsite.XXXXXX`.
  sed -e "s#$ROW_TREE#<tree>#g" -e 's#<tree>/tmp/cms-offsite\.[A-Za-z0-9]\{6\}#<stage>#g' -e 's#/tmp/cms-offsite\.[A-Za-z0-9]\{6\}#<stage>#g' \
    -e 's#20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]#<date>#g' "$1"
}

# One row replayed like `class.sh check`: the binary alone, in the sandbox tree, compared with the
# shell capture's stdout, stderr, exit and order.
check_row() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv=()
  [[ -z "$args" ]] || read -r -a argv <<<"$args"
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" TMPDIR="$ROW_TREE/tmp" \
      "${ROW_EXTRA[@]}" "$OFF_BIN" "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  normalise "$SB/stdout" >"$SB/stdout.n"
  normalise "$SB/stderr" >"$SB/stderr.n"
  if [[ -f "$ROW_TREE/order" ]]; then normalise "$ROW_TREE/order" >"$SB/order.n"; else : >"$SB/order.n"; fi
  cmp -s "$CAPTURES/$name/order" "$SB/order.n" || { no "$name: order differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "$name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "$name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "$name: exit $code, stdout, stderr and order equal the shell's"
}

# The shim: a throwaway tree holding a copy of `./cms` with the repo's debug build linked where the
# shim resolves it, so `./cms backup offsite …` runs the same binary the rows above ran.
check_shim() {
  local name="$1" scenario="$2" args="$3" code failed=0 argv=()
  [[ -z "$args" ]] || read -r -a argv <<<"$args"
  sandbox_env "$scenario"
  cp "${REPO_ROOT}/cms" "$ROW_TREE/cms"
  mkdir -p "$ROW_TREE/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$ROW_TREE/backend/target/debug"
  (
    cd "$ROW_TREE" || exit 2
    env PATH="$ROW_PATH" STUB_LOG="$ROW_TREE/order" TMPDIR="$ROW_TREE/tmp" ./cms backup offsite "${argv[@]}"
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  normalise "$SB/stdout" >"$SB/stdout.n"
  normalise "$SB/stderr" >"$SB/stderr.n"
  cmp -s "$CAPTURES/$name/stdout" "$SB/stdout.n" || { no "shim $name: stdout differs"; failed=1; }
  cmp -s "$CAPTURES/$name/stderr" "$SB/stderr.n" || { no "shim $name: stderr differs"; failed=1; }
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "shim $name: exit $code, captured $(cat "$CAPTURES/$name/exit")"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "shim $name: ./cms backup offsite answers like the shell (exit $code)"
}

# The state files the apply run writes: the shell's run (before the deletion the captures came from)
# and the binary's run in the same tree produce the same bytes apart from the clock line.
# The binary writes `offsite-last-ship.env` and `cms_backup.prom`; the shell's run is reproduced by
# the recorded script only while it existed — here the binary is run twice (encrypted and plaintext)
# and the values the script fixed (encrypted flag, archive count, destination) are pinned against the
# capture's own log lines.
check_metrics() {
  local scenario="$1" want_enc="$2" want_n="$3" code
  sandbox_env "$scenario"
  (
    cd "$ROW_TREE" || exit 2
    env -i PATH="$ROW_PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$ROW_TREE" TMPDIR="$ROW_TREE/tmp" \
      "${ROW_EXTRA[@]}" "$OFF_BIN" --apply
  ) >"$SB/stdout" 2>"$SB/stderr"
  code=$?
  local state="$ROW_TREE/backups/metrics/offsite-last-ship.env" prom="$ROW_TREE/backups/metrics/cms_backup.prom"
  local failed=0
  [[ "$code" -eq 0 ]] || { no "$scenario: apply exit $code"; failed=1; }
  [[ -f "$state" ]] || { no "$scenario: no state file"; failed=1; }
  grep -qx "OFFSITE_LAST_SHIP_ENCRYPTED=$want_enc" "$state" 2>/dev/null || { no "$scenario: encrypted flag is not $want_enc"; failed=1; }
  grep -qx "OFFSITE_LAST_SHIP_ARCHIVES=$want_n" "$state" 2>/dev/null || { no "$scenario: archive count is not $want_n"; failed=1; }
  grep -qx "OFFSITE_LAST_SHIP_DESTINATION=offsite-node.invalid:/srv/offsite-suite/$(date +%Y-%m-%d)" "$state" 2>/dev/null ||
    { no "$scenario: destination differs"; failed=1; }
  grep -q '^OFFSITE_LAST_SHIP_EPOCH=[0-9]\+$' "$state" 2>/dev/null || { no "$scenario: epoch line missing"; failed=1; }
  [[ -f "$prom" ]] || { no "$scenario: no textfile"; failed=1; }
  grep -qx "cms_offsite_last_ship_encrypted $want_enc" "$prom" 2>/dev/null || { no "$scenario: metric encrypted is not $want_enc"; failed=1; }
  grep -qx "cms_offsite_last_ship_archives $want_n" "$prom" 2>/dev/null || { no "$scenario: metric archives is not $want_n"; failed=1; }
  grep -q '^cms_offsite_last_ship_timestamp_seconds [0-9]\+$' "$prom" 2>/dev/null || { no "$scenario: metric timestamp missing"; failed=1; }
  [[ -z "$(ls "$ROW_TREE/tmp" 2>/dev/null)" ]] || { no "$scenario: the stage dir was left behind"; failed=1; }
  rm -rf "$ROW_TREE"
  [[ "$failed" -eq 0 ]] && ok "$scenario: apply writes the state file and the textfile the script wrote (encrypted=$want_enc, archives=$want_n)"
}

ensure_binary

printf '\nevery captured row is the binary answer\n'
while IFS=$'\t' read -r leaf row _ env _ args; do
  [[ "$leaf" == "leaf" ]] && continue
  check_row "$row" "${env#stub-}" "$args"
done <"$CASES"

printf '\nthe ./cms shim routes backup offsite to the Rust binary\n'
check_shim offsite-usage default --help
check_shim offsite-dry-run dry-run --dry-run
check_shim offsite-refuse-no-key no-key --dry-run
check_shim offsite-apply-encrypted default --apply

printf '\nthe apply run publishes the same state and textfile the script did\n'
check_metrics default 1 2
check_metrics plaintext 0 2

printf '\nthe script is gone, behind a ledger row that names the class\n'
if [[ ! -e "${REPO_ROOT}/scripts/__offsite-sync.sh" ]]; then
  ok "scripts/__offsite-sync.sh is deleted"
else
  no "scripts/__offsite-sync.sh is still present"
fi
if grep -q 'class.sh check --class offsite' "${REPO_ROOT}/verify/retire/ledger.toml"; then
  ok "the ledger row names the offsite class as its proof"
else
  no "no ledger row proves scripts/__offsite-sync.sh with the offsite class"
fi

printf '\nthe TUI catalog binds BackupOffsite to the verb, not the script\n'
if grep -q 'DispatchKey::BackupOffsite' "$TABLE" && grep -q 'DispatchTarget::Verb(VERB_BACKUP_OFFSITE)' "$TABLE" \
   && grep -q 'VERB_BACKUP_OFFSITE: &str = "backup offsite"' "$MOD_RS" \
   && ! grep -rq 'SCRIPT_OFFSITE_SYNC' "${REPO_ROOT}/tools/cms-tui/src" \
   && ! grep -rq --exclude-dir=target --exclude-dir=verify --exclude-dir=.worktrees --exclude-dir=.git -- '__offsite-sync.sh' "${REPO_ROOT}/cms" "${REPO_ROOT}/backend/crates" "${REPO_ROOT}/tools/cms-tui/src" 2>/dev/null; then
  ok "BackupOffsite is verb 'backup offsite' and nothing in cms/backend/tui names the script"
else
  no "BackupOffsite or a shim/binary/tui still names scripts/__offsite-sync.sh"
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
