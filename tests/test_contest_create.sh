#!/usr/bin/env bash
# tests/test_contest_create.sh — pin the behaviour of `cms-contest` create (cms_cli::contest_create).
#
# WHY stubs: the real path runs `docker exec -i cms-log-service python3 -` and writes a contest into
# the database, and the name allowlist must refuse before anything is written. docker and python3
# are stubbed in a throwaway tree; the real yq/jq read the fixture files. `scripts/__create_contests.sh`
# is gone: the Rust `cms-contest` answers this verb.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
CONTEST_BIN="${REPO_ROOT}/backend/target/debug/cms-contest"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

newer_source() {
  find "${REPO_ROOT}/backend/crates/cms-cli" -name '*.rs' -newer "${CONTEST_BIN}" -print -quit 2>/dev/null
}

ensure_binary() {
  if [[ -x "${CONTEST_BIN}" ]] && [[ -z "$(newer_source)" ]]; then
    return 0
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    printf 'FAIL: cargo not found, and %s is missing or older than its sources\n' "${CONTEST_BIN}" >&2
    exit 1
  fi
  ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-contest ) || exit 1
  [[ -x "${CONTEST_BIN}" ]] || { printf 'FAIL: %s was not built\n' "${CONTEST_BIN}" >&2; exit 1; }
}

ensure_binary

SANDBOXES=()
cleanup() { rm -rf "${SANDBOXES[@]+"${SANDBOXES[@]}"}"; }
trap cleanup EXIT

# A throwaway tree holding the fixtures and a docker stub that records the hand-off and answers
# the program's own last line. The stub `python3` is on PATH for the in-container branch.
new_sandbox() {
  SB="$(mktemp -d)"
  SANDBOXES+=("${SB}")
  mkdir -p "${SB}/bin"
  cat >"${SB}/contests.yaml" <<'YAML'
contests:
  - name: practice-2024
    description: A practice contest
    start_time: 2024-03-01T10:00:00
    end_time: 2024-03-01T12:00:00
    token_mode: finite
    token_max_number: 100
    token_gen_time: 30
    max_submission_number: 50
    min_submission_interval: 60
  - name: advanced_2024
    description: Expert level problems
    start_time: 2024-03-08T14:00:00
    end_time: 2024-03-08T17:00:00
YAML
  cat >"${SB}/contests.json" <<'JSON'
{
  "contests": [
    {
      "name": "json-contest",
      "description": "From JSON",
      "start_time": "2024-04-01T09:00:00",
      "end_time": "2024-04-01T11:00:00"
    }
  ]
}
JSON
  cat >"${SB}/contests-bad.json" <<'JSON'
{
  "contests": [
    {
      "name": "bad name!",
      "description": "Invalid",
      "start_time": "2024-04-01T09:00:00",
      "end_time": "2024-04-01T11:00:00"
    }
  ]
}
JSON
  cat >"${SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  exec)
    if [[ "${4:-}" == "python3" ]]; then
      input="$(cat)"
      printf 'argv: %s\n' "$*" >> "${STUB_LOG:-/dev/null}"
      printf 'stdin-bytes: %s\n' "$(printf '%s' "${input}" | wc -c | tr -d ' ')" >> "${STUB_LOG:-/dev/null}"
      printf '✓ Created contest: %s (ID: 1)\n' "${6:-}"
      exit 0
    fi
    ;;
esac
exit 0
STUB
  chmod +x "${SB}/bin/docker"
  : > "${SB}/order"
}

# Runs the binary inside the sandbox with the docker stub on PATH; prints its exit code.
run_bin() {
  ( cd "${SB}" && PATH="${SB}/bin:${PATH}" CMS_REPO_ROOT="${SB}" STUB_LOG="${SB}/order" \
      "${CONTEST_BIN}" "$@" ) >"${SB}/out" 2>"${SB}/err"
  echo $?
}

# --- 1. the usage line names the command the operator types ----------------------------------
new_sandbox
code="$(run_bin create --help)"
[[ "$code" == "1" ]] && ok "--help exits 1 as the script's usage() did" || no "--help exits ${code}"
grep -qF "Usage: ./cms contest create [OPTIONS]" "${SB}/out" && \
  ok "the usage line names ./cms contest create" || no "the usage line names ./cms contest create"
grep -qF -- "-f, --file FILE" "${SB}/out" && ok "the usage lists --file" || no "the usage lists --file"

# --- 2. a missing file and an unknown option are refused before the banner -------------------
new_sandbox
code="$(run_bin create)"
[[ "$code" == "1" ]] && ok "no --file exits 1" || no "no --file exits ${code}"
grep -qF "Error: Input file required" "${SB}/out" && ok "names the missing file" || no "names the missing file"
new_sandbox
code="$(run_bin create --nope)"
[[ "$code" == "1" ]] && ok "an unknown option exits 1" || no "an unknown option exits ${code}"
grep -qF "Unknown option: --nope" "${SB}/out" && ok "the unknown option is reported" || no "the unknown option is reported"

# --- 3. a missing file on disk and an undetectable suffix are refused ------------------------
new_sandbox
code="$(run_bin create --file contests-gone.yaml)"
[[ "$code" == "1" ]] && ok "a missing file exits 1" || no "a missing file exits ${code}"
grep -qF "Error: File not found: contests-gone.yaml" "${SB}/out" && ok "names the missing path" || no "names the missing path"
printf 'nope\n' > "${SB}/contests.txt"
code="$(run_bin create --file contests.txt)"
[[ "$code" == "1" ]] && ok "an unknown suffix exits 1" || no "an unknown suffix exits ${code}"
grep -qF "Error: Cannot detect file type. Please specify with --type" "${SB}/out" && \
  ok "names the type refusal" || no "names the type refusal"

# --- 4. the YAML dry run uses the defaults and writes nothing ---------------------------------
new_sandbox
code="$(run_bin create --file contests.yaml --dry-run)"
[[ "$code" == "0" ]] && ok "yaml --dry-run exits 0" || no "yaml --dry-run exits ${code}"
grep -qF "Found 2 contest(s) to create" "${SB}/out" && ok "counts the two contests" || no "counts the two contests"
grep -qF "Token Mode: finite" "${SB}/out" && ok "reads a field that is set" || no "reads a field that is set"
grep -qF "Token Mode: disabled" "${SB}/out" && ok "falls back to the disabled default" || no "falls back to the disabled default"
grep -qF "Dry run complete. No contests were created." "${SB}/out" && ok "prints the dry-run ending" || no "prints the dry-run ending"
[[ -s "${SB}/order" ]] && no "a dry run ran the hand-off" || ok "a dry run runs no hand-off"

# --- 5. the real hand-off carries the nine values and the python program --------------------
new_sandbox
code="$(run_bin create --file contests.json)"
[[ "$code" == "0" ]] && ok "json create exits 0" || no "json create exits ${code}"
grep -qF "argv: exec -i cms-log-service python3 - json-contest From JSON 2024-04-01T09:00:00 2024-04-01T11:00:00 disabled 100 30 50 60" "${SB}/order" && \
  ok "the hand-off rides the docker exec argv with the script's defaults" || \
  no "the hand-off argv: $(head -1 "${SB}/order")"
grep -qF "stdin-bytes: 1073" "${SB}/order" && ok "the program text is the child's stdin" || \
  no "the program text bytes: $(tail -1 "${SB}/order")"
grep -qF "✓ Created contest: json-contest (ID: 1)" "${SB}/out" && ok "relays the child's created line" || no "relays the child's created line"
grep -qF "✓ All contests created successfully!" "${SB}/out" && ok "prints the success ending" || no "prints the success ending"

# --- 6. an invalid name is refused on stderr and writes nothing ------------------------------
new_sandbox
code="$(run_bin create --file contests-bad.json)"
[[ "$code" == "1" ]] && ok "an invalid name exits 1" || no "an invalid name exits ${code}"
grep -qF "Error: invalid contest name 'bad name!' — must match ^[A-Za-z0-9_-]+\$" "${SB}/err" && \
  ok "the invalid name is refused on stderr" || no "the invalid name refusal: $(head -1 "${SB}/err")"
[[ -s "${SB}/order" ]] && no "an invalid name ran the hand-off" || ok "an invalid name runs no hand-off"

# --- 7. the missing tool refusals name the installer lines ----------------------------------
new_sandbox
mkdir -p "${SB}/tool-less"
ln -sf "$(command -v bash)" "${SB}/tool-less/bash"
ln -sf "$(command -v dirname)" "${SB}/tool-less/dirname"
ln -sf "$(command -v pwd)" "${SB}/tool-less/pwd"
( cd "${SB}" && PATH="${SB}/tool-less" "${CONTEST_BIN}" create --file "${SB}/contests.yaml" --dry-run >"${SB}/out" 2>&1; echo $? ) > "${SB}/code"
code="$(cat "${SB}/code")"
[[ "$code" == "1" ]] && ok "a missing yq exits 1" || no "a missing yq exits ${code}"
grep -qF "Error: 'yq' is required for YAML processing" "${SB}/out" && ok "names the missing yq" || no "names the missing yq"
( cd "${SB}" && PATH="${SB}/tool-less" "${CONTEST_BIN}" create --file "${SB}/contests.json" --dry-run >"${SB}/out" 2>&1; echo $? ) > "${SB}/code"
code="$(cat "${SB}/code")"
[[ "$code" == "1" ]] && ok "a missing jq exits 1" || no "a missing jq exits ${code}"
grep -qF "Error: 'jq' is required for JSON processing" "${SB}/out" && ok "names the missing jq" || no "names the missing jq"

# --- summary --------------------------------------------------------------------------------
printf '\n== summary ==\npass: %s  fail: %s\n' "${pass}" "${fail}"
[[ "${fail}" -eq 0 ]] && echo "ALL PASS"
[[ "${fail}" -eq 0 ]]
