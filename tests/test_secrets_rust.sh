#!/usr/bin/env bash
# tests/test_secrets_rust.sh — pin what `./cms secrets` does: the shim routes the verb to the Rust
# `cms-secrets`, which answers the argument surface, the read-only `--audit`, `--generate` and the
# `--apply` rotation itself (the TUI wrapper line never appears and nothing is relayed).
# WHY a sandbox tree: the audit reads the tree's `.env` and config files and `--generate`/`--apply`
# write the tree's secrets and config files, so every row runs against a throwaway tree, never this
# checkout's live `.env`.

set -uo pipefail
LC_ALL=C
export LC_ALL

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
readonly SECRETS_BIN="${REPO_ROOT}/backend/target/debug/cms-secrets"
readonly CAPTURES="${REPO_ROOT}/verify/control-plane/secrets-class"
readonly SANDBOX="${REPO_ROOT}/verify/control-plane/classes/secrets/sandbox.sh"
readonly CASES="${REPO_ROOT}/verify/control-plane/secrets-class-cases.tsv"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ensure_binary() {
  if [[ -x "$SECRETS_BIN" ]] && [[ -z "$(find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "$SECRETS_BIN" -print -quit)" ]]; then
    return 0
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-secrets ) || exit 1
  [[ -x "$SECRETS_BIN" ]] || { printf 'FAIL: %s was not built\n' "$SECRETS_BIN" >&2; exit 1; }
}

install_stubs() {
  mkdir -p "$SB/bin"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/docker"
  printf '#!/usr/bin/env bash\nexit 0\n' > "$SB/bin/make"
  chmod +x "$SB/bin/docker" "$SB/bin/make"
}

# Compare the three answers with the shell's capture, rejecting the TUI wrapper line the shim used
# to print.
compare() {
  local name="$1" code="$2" label="$3"
  [[ "$code" == "$(cat "$CAPTURES/$name/exit")" ]] || { no "$label: exit $code, captured $(cat "$CAPTURES/$name/exit")"; return; }
  cmp -s "$SB/stdout" "$CAPTURES/$name/stdout" || { no "$label: stdout differs"; return; }
  cmp -s "$SB/stderr" "$CAPTURES/$name/stderr" || { no "$label: stderr differs"; return; }
  if grep -q 'Error: command exited with status' "$SB/stderr"; then
    no "$label: the TUI wrapper line appeared"
    return
  fi
  ok "$label: exit $code, stdout and stderr equal the shell's"
}

# The shim path: `./cms secrets <args>` from the repo root. `./cms` `cd`s to its own directory and
# pins CMS_REPO_ROOT to "$PWD", so the rows it answers without reading a tree run here.
check_row() {
  local name="$1" label="$2"
  shift 2
  ( cd "$REPO_ROOT" && PATH="$SB/bin:$PATH" ./cms secrets "$@" ) >"$SB/stdout" 2>"$SB/stderr"
  compare "$name" "$?" "$label"
}

# The audit rows: the shim's own handover (`CMS_REPO_ROOT` is "$PWD" after its `cd`), so the tree is
# the directory the binary is started in — a throwaway one, with the stubs first on PATH.
check_audit() {
  local name="$1" scenario="$2" label="$3" tree
  tree="$(bash "$SANDBOX" "$scenario" | sed -n 's/^TREE=//p')"
  ( cd "$tree" && PATH="$SB/bin:$PATH" "$SECRETS_BIN" --audit ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  rm -rf "$tree"
  compare "$name" "$code" "$label"
}

# The generate rows: the file bytes and the `.htpasswd` the binary writes must equal the shell's for
# the same stub call order. The timestamp line is the one byte run that can differ between the two
# runs, so it is normalised before the comparison.
#
# The sandbox prints TREE plus the scenario's switches; building one tree per lookup would orphan
# the trees the switch lookup did not name, so the tree is built once and the switches are read off
# its layout.
sandbox_tree() {
  bash "$SANDBOX" "$1" | sed -n 's/^TREE=//p'
}

stamp_free() {
  sed -E 's/^# Generated secrets — .*$/# Generated secrets — <ts>/' "$1"
}

# The scenario's row environment in `SCENARIO_ENV`: the stub counter directory the sandbox made
# (`$tree/.stub`), or the scenario's own PATH for the no-openssl tree. A second sandbox run would
# orphan a tree of its own, so the switches are read off the tree's own layout.
SCENARIO_ENV=()
scenario_env() {
  local scenario="$1" tree="$2"
  case "$scenario" in
    generate-noopenssl) SCENARIO_ENV=(PATH="$tree/no-openssl" CMS_STUB_DIR="$tree/.stub") ;;
    apply-* | tty-yes | tty-no | tty-empty)
      SCENARIO_ENV=(PATH="$tree/bin:$PATH" STUB_LOG="$tree/order" CMS_STUB_DIR="$tree/.stub")
      [[ -f "$tree/.stub-code" ]] && SCENARIO_ENV+=(STUB_CODE=1) || true
      ;;
    *) SCENARIO_ENV=(PATH="$tree/bin:$PATH" CMS_STUB_DIR="$tree/.stub") ;;
  esac
}

check_generate_bytes() {
  local scenario="$1" outfile="$2" label="$3" shell_tree bin_tree failed=0 sidecar
  bin_tree="$(sandbox_tree "$scenario")"
  scenario_env "$scenario" "$bin_tree"
  ( cd "$bin_tree" && env "${SCENARIO_ENV[@]}" CMS_REPO_ROOT="$bin_tree" \
      "$SECRETS_BIN" --generate --out "$outfile" ) >/dev/null 2>&1
  local bin_code=$?
  # The shell script is the reference while it is still shipped; its output is recorded under the
  # row's `mutated/` sidecars for the runs after its retirement.
  if [[ -f "$REPO_ROOT/scripts/__secrets-rotate.sh" ]]; then
    shell_tree="$(sandbox_tree "$scenario")"
    scenario_env "$scenario" "$shell_tree"
    ( cd "$shell_tree" && env "${SCENARIO_ENV[@]}" \
        bash "$shell_tree/scripts/__secrets-rotate.sh" --generate --out "$outfile" ) >/dev/null 2>&1
    local shell_code=$?
    [[ "$shell_code" == "$bin_code" ]] || { no "$label: binary exit $bin_code, shell $shell_code"; failed=1; }
    cmp -s <(stamp_free "$shell_tree/$outfile") <(stamp_free "$bin_tree/$outfile") || { no "$label: $outfile differs from the shell's (beyond the timestamp)"; failed=1; }
    cmp -s "$shell_tree/$outfile.htpasswd" "$bin_tree/$outfile.htpasswd" || { no "$label: $outfile.htpasswd differs from the shell's"; failed=1; }
    rm -rf "$shell_tree"
  else
    # The sidecars carry no leading dot: `.env.*` is gitignored, so a recorded `.env.new` could not
    # be committed under its own name and is stored as `env.new`.
    if [[ "$outfile" == "alt.env" ]]; then sidecar="$CAPTURES/secrets-generate-out/mutated"; else sidecar="$CAPTURES/secrets-generate-default/mutated"; fi
    local recorded="${outfile#.}"
    cmp -s <(stamp_free "$bin_tree/$outfile") <(stamp_free "$sidecar/$recorded") || { no "$label: $outfile differs from the recorded shell output"; failed=1; }
    cmp -s "$bin_tree/$outfile.htpasswd" "$sidecar/$recorded.htpasswd" || { no "$label: $outfile.htpasswd differs from the recorded shell output"; failed=1; }
    [[ "$bin_code" == 0 ]] || { no "$label: binary exit $bin_code"; failed=1; }
  fi
  rm -rf "$bin_tree"
  [[ "$failed" -eq 0 ]] && ok "$label: $outfile and its .htpasswd equal the shell's, byte for byte"
}

# `--generate` answers in the binary itself: a tree with scripts/__secrets-rotate.sh removed must still
# produce the file, so a relay to the script would be caught here.
check_generate_without_script() {
  local tree
  tree="$(sandbox_tree generate)"
  rm -f "$tree/scripts/__secrets-rotate.sh"
  scenario_env generate "$tree"
  ( cd "$tree" && env "${SCENARIO_ENV[@]}" CMS_REPO_ROOT="$tree" "$SECRETS_BIN" --generate ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  if [[ "$code" -eq 0 && -f "$tree/.env.new" && -f "$tree/.env.new.htpasswd" ]]; then
    ok "cms secrets --generate works without scripts/__secrets-rotate.sh (no relay)"
  else
    no "cms secrets --generate without scripts/__secrets-rotate.sh exited $code"
  fi
  rm -rf "$tree"
}

# `./cms secrets --generate` in a tree with the shim: the shim resolves the debug build through
# `backend/target/debug`, so the tree links it and runs the same binary.
check_shim_generate() {
  local tree
  tree="$(sandbox_tree generate)"
  cp "${REPO_ROOT}/cms" "$tree/cms"
  mkdir -p "$tree/backend/target"
  ln -s "${REPO_ROOT}/backend/target/debug" "$tree/backend/target/debug"
  scenario_env generate "$tree"
  ( cd "$tree" && env "${SCENARIO_ENV[@]}" ./cms secrets --generate ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  if [[ "$code" -eq 0 && -f "$tree/.env.new" && -f "$tree/.env.new.htpasswd" ]]; then
    ok "cms secrets --generate routes through the shim to Rust (exit 0, file written)"
  else
    no "cms secrets --generate through the shim exited $code"
  fi
  rm -rf "$tree"
}

# Every `secrets-generate` and `secrets-apply` row the class captured is the binary's answer too:
# the class's own list, replayed here so this test fails when a row is added to the class and not
# answered. The PTY rows (`stub-tty-*`) and the `--push` rows whose order names the mktemp stub
# are driven by the class check itself (both need a pseudo-terminal or the class's order file);
# they are skipped here rather than re-implemented a second way.
check_rows_by_binary() {
  local leaf row scenario args tree code
  while IFS=$'\t' read -r leaf row _ scenario _ args; do
    case "$leaf" in secrets-generate | secrets-apply) ;; *) continue ;; esac
    case "$scenario" in stub-tty-*) continue ;; esac
    tree="$(sandbox_tree "${scenario#stub-}")"
    read -r -a argv <<<"${args:-}"
    scenario_env "${scenario#stub-}" "$tree"
    ( cd "$tree" && env "${SCENARIO_ENV[@]}" CMS_REPO_ROOT="$tree" \
        "$SECRETS_BIN" "${argv[@]}" ) >"$SB/stdout" 2>"$SB/stderr"
    code=$?
    sed -i "s#$tree#<tree>#g" "$SB/stdout" "$SB/stderr"
    rm -rf "$tree"
    compare "$row" "$code" "$row answers in Rust"
  done <"$CASES"
}

# The three files `--apply` rewrites must equal the shell's bytes. Two identical fresh trees: the
# shell script run in one (when it is still shipped — the capture is the reference after its
# deletion) and the binary in the other; nothing is normalised. The sidecar files under
# `secrets-apply-ok/mutated/` are the shell's output, recorded when the row was captured.
check_apply_mutations() {
  local shell_tree bin_tree file failed=0
  bin_tree="$(sandbox_tree apply-ok)"
  scenario_env apply-ok "$bin_tree"
  ( cd "$bin_tree" && env "${SCENARIO_ENV[@]}" CMS_REPO_ROOT="$bin_tree" "$SECRETS_BIN" --apply ) >/dev/null 2>&1
  # The sidecars carry a name git does not ignore: a bare `config.toml` is gitignored, so the
  # recorded shell output is `config.toml.expected`, `admin-panel.env` and `config.funnel.htpasswd`.
  for file in config.toml admin-panel/.env config/funnel.htpasswd; do
    case "$file" in
      admin-panel/.env) local expected="$CAPTURES/secrets-apply-ok/mutated/admin-panel.env" ;;
      config/funnel.htpasswd) local expected="$CAPTURES/secrets-apply-ok/mutated/config.funnel.htpasswd" ;;
      *) local expected="$CAPTURES/secrets-apply-ok/mutated/config.toml.expected" ;;
    esac
    if ! cmp -s "$bin_tree/$file" "$expected"; then
      no "apply mutations: the binary's $file differs from the shell's"
      failed=1
    fi
  done
  # When the shell script is still shipped, run it in a second identical tree and compare the two
  # outputs directly: the sidecar above was taken from exactly that run.
  if [[ -f "$REPO_ROOT/scripts/__secrets-rotate.sh" ]]; then
    shell_tree="$(sandbox_tree apply-ok)"
    scenario_env apply-ok "$shell_tree"
    ( cd "$shell_tree" && env "${SCENARIO_ENV[@]}" bash "$shell_tree/scripts/__secrets-rotate.sh" --apply ) >/dev/null 2>&1
    for file in config.toml admin-panel/.env config/funnel.htpasswd; do
      cmp -s "$shell_tree/$file" "$bin_tree/$file" || { no "apply mutations: shell and binary $file differ"; failed=1; }
    done
    rm -rf "$shell_tree"
  fi
  rm -rf "$bin_tree"
  [[ "$failed" -eq 0 ]] && ok "apply mutations: config.toml, admin-panel/.env and config/funnel.htpasswd equal the shell's"
}

# `--apply` answers in the binary itself: a tree with scripts/__secrets-rotate.sh removed still
# rewrites config.toml, so a relay to the script would be caught here.
check_apply_without_script() {
  local tree
  tree="$(sandbox_tree apply-ok)"
  rm -f "$tree/scripts/__secrets-rotate.sh"
  scenario_env apply-ok "$tree"
  ( cd "$tree" && env "${SCENARIO_ENV[@]}" CMS_REPO_ROOT="$tree" "$SECRETS_BIN" --apply ) >"$SB/stdout" 2>"$SB/stderr"
  local code=$?
  if [[ "$code" -eq 0 ]] && grep -q '^POSTGRES_PASSWORD = "newpg"$' "$tree/config.toml"; then
    ok "cms secrets --apply works without scripts/__secrets-rotate.sh (no relay)"
  else
    no "cms secrets --apply without scripts/__secrets-rotate.sh exited $code"
  fi
  rm -rf "$tree"
}

ensure_binary
install_stubs
check_row secrets-help "cms secrets --help answers in Rust" --help
check_row secrets-noargs "cms secrets with no mode answers in Rust"
check_row secrets-unknown "cms secrets --nope answers in Rust" --nope
check_audit secrets-audit-noenv no-env "cms secrets --audit on a tree with no .env answers in Rust"
check_audit secrets-audit-weak weak "cms secrets --audit on weak secrets answers in Rust"
check_audit secrets-audit-clean clean "cms secrets --audit on strong secrets answers in Rust"
check_generate_bytes generate .env.new "cms secrets --generate writes the shell's bytes"
check_generate_bytes generate alt.env "cms secrets --generate --out writes the shell's bytes"
check_generate_without_script
check_shim_generate
check_rows_by_binary
check_apply_mutations
check_apply_without_script
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] && printf 'ALL PASS\n'
[[ "$fail" -eq 0 ]]
