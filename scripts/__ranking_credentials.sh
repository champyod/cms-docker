#!/usr/bin/env bash
# scripts/__ranking_credentials.sh — render the ranking server's credential file from the environment.
#
# WHAT IT DECIDES: what username and password the classic ranking server authenticates with, and
# whether that pair may be written at all. The pair is never stored in this repository: F-102 found
# the live values tracked in config/cms.ranking.toml and F-309 found the same pair shipped as the
# default in the sample every deploy copies, so a clone carried a working credential and the
# template handed it to every new deployment.
#
# WHY THE FILE IS RENDERED RATHER THAN TRACKED: the upstream ranking server reads exactly one TOML
# file, and the values have to come from the deployment's environment — the keys that used to carry
# them (RANKING_USERNAME, RANKING_PASSWORD) are retired, so the config sync deletes them again. The
# rendered file is a deploy artifact, untracked and 0600, and a tracked path is refused outright so
# a credential cannot be added back to git by running this.
#
# Modes:
#   render [--out FILE]  render config/cms.ranking.toml from the sample and the environment
#                        (CMS_RANKING_USERNAME, CMS_RANKING_PASSWORD); writes 0600 and prints no value
#   render-core [--out FILE]
#                        write the environment's pair into the ranking URL of the generated core
#                        config (config/cms.toml), which is what the proxy service posts scores
#                        with; refuses when the pair is unset
#   check [--template] [FILE]
#                        exit 0 when FILE carries a usable password, 1 when it is empty or a
#                        placeholder, 2 when the file is missing (default: the rendered file, else
#                        the sample). With --template the question is the opposite: exit 0 only when
#                        the file carries no credential at all, because a template is copied to
#                        every deployment (F-309).
#   generate             print a fresh pair as CMS_RANKING_USERNAME=/CMS_RANKING_PASSWORD= lines
#
# Exit codes: 0 ok, 1 refused/invalid, 2 missing input, 3 the tracked-path check could not run.

set -euo pipefail
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# WHY the shared helpers and not a local logger: this script refuses deploys, so its exit codes and
# message shapes have to be the ones every other gate prints — and a private `die` is a second
# definition the lib-contract gate rejects outright.
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"

SAMPLE_REL="config/cms.ranking.sample.toml"
TARGET_REL="config/cms.ranking.toml"
# The shortest password this script will render. The funnel uses the same floor for its htpasswd; a
# ranking login is the only gate in front of every scoreboard write, so it is not weaker than it.
MIN_PASSWORD_LENGTH=12

usage() {
  cat <<'EOF'
Usage: __ranking_credentials.sh <mode> [options]

  render [--out FILE]   Render the ranking config from config/cms.ranking.sample.toml and the
                        environment (CMS_RANKING_USERNAME, CMS_RANKING_PASSWORD). Refuses a missing,
                        empty, placeholder or too-short password, and refuses a git-tracked target.
  render-core [--out FILE]
                        Write the same pair into the ranking URL of the generated core config
                        (config/cms.toml) that the proxy posts scores to. Refuses when either
                        variable is unset; leaves a config without a ranking URL alone.
  check [--template] [FILE]
                        Exit 0 when FILE carries a usable password, 1 when it is empty or a
                        placeholder, 2 when the file is missing. --template asks the opposite
                        question: exit 0 only when the file ships no credential at all.
  generate              Print a fresh pair as CMS_RANKING_USERNAME=/CMS_RANKING_PASSWORD= lines.
EOF
}

# A TOML basic string with the two characters that would end or corrupt it escaped.
toml_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  printf '%s' "${value//\"/\\\"}"
}

# The value of a top-level `key = "..."` line, unescaped well enough to compare and length-check.
toml_string_value() {
  local file="$1" key="$2" raw
  raw="$(sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*\"\\(.*\\)\"[[:space:]]*$/\\1/p" "$file" 2>/dev/null | head -1)"
  sed -e 's/\\"/"/g' <<<"${raw}"
}

# Whether a value is a credential rather than a placeholder. The families below are the ones a
# template ships: a blank value, a CHANGE_ME/YOUR_ marker, a literal placeholder, the username
# itself, or anything shorter than the floor.
is_usable_password() {
  local value="$1" user="$2"
  [[ -n "$value" ]] || return 1
  (( ${#value} >= MIN_PASSWORD_LENGTH )) || return 1
  [[ "$value" != "$user" ]] || return 1
  case "$value" in
    CHANGE_ME*|YOUR_*|*PASSWORD_HERE*|*GENERATE_WITH*|*changeme*|*placeholder*) return 1 ;;
  esac
  return 0
}

# Whether git tracks this path: 0 tracked, 1 untracked, 3 the question could not be answered.
# WHY a distinct 3: an unanswerable check must stop the render, because "probably untracked" is how
# a credential ends up in a public repository.
is_tracked() {
  local path="$1"
  command -v git >/dev/null 2>&1 || return 3
  ( cd "${REPO_ROOT}" && git ls-files --error-unmatch -- "$path" >/dev/null 2>&1 ) && return 0
  ( cd "${REPO_ROOT}" && git rev-parse --git-dir >/dev/null 2>&1 ) || return 1
  return 1
}

cmd_check() {
  local template=0
  while [[ "${1:-}" == "--template" ]]; do template=1; shift; done
  local file="${1:-}"
  if [[ -z "$file" ]]; then
    if [[ -f "${REPO_ROOT}/${TARGET_REL}" ]]; then
      file="${REPO_ROOT}/${TARGET_REL}"
    else
      file="${REPO_ROOT}/${SAMPLE_REL}"
    fi
  fi
  [[ -f "$file" ]] || { printf 'MISSING %s\n' "$file"; return 2; }
  local user pass
  user="$(toml_string_value "$file" username)"
  pass="$(toml_string_value "$file" password)"
  # A template is judged by presence, not strength: F-102 was a *weak-looking* default that was
  # nevertheless the live pair for a while, and any non-empty value in a file every deploy copies
  # is a credential the world can read.
  if (( template )); then
    if [[ -z "$user" && -z "$pass" ]]; then
      printf 'CLEAN %s\n' "$file"
      return 0
    fi
    printf 'SHIPPED %s\n' "$file"
    return 1
  fi
  if is_usable_password "$pass" "$user"; then
    printf 'OK %s\n' "$file"
    return 0
  fi
  printf 'WEAK %s\n' "$file"
  return 1
}

# The pair, read once for both modes: the server-side file and the proxy's ranking URL must carry
# the same credential, and a second parsing of the environment would let them disagree.
_read_env_pair() {
  RANKING_USER_VALUE="${CMS_RANKING_USERNAME:-}"
  RANKING_PASS_VALUE="${CMS_RANKING_PASSWORD:-}"
  [[ -n "$RANKING_USER_VALUE" ]] || log_die "CMS_RANKING_USERNAME is unset — the ranking credential is rendered from the environment, never read from this repository"
  [[ -n "$RANKING_PASS_VALUE" ]] || log_die "CMS_RANKING_PASSWORD is unset — the ranking credential is rendered from the environment, never read from this repository"
  case "$RANKING_USER_VALUE" in *:*|*[[:space:]]*) log_die "CMS_RANKING_USERNAME must not contain ':' or whitespace" ;; esac
  is_usable_password "$RANKING_PASS_VALUE" "$RANKING_USER_VALUE" \
    || log_die "CMS_RANKING_PASSWORD is not a usable credential (blank, a placeholder, equal to the username, or shorter than ${MIN_PASSWORD_LENGTH} characters)"
}

# Percent-encoding for the userinfo of a URL, so a password holding '@', '/' or ':' still produces
# one URL the ranking server can parse instead of a second host and a truncated secret.
_urlencode() {
  local out="" c i
  for (( i = 0; i < ${#1}; i++ )); do
    c="${1:i:1}"
    case "$c" in
      [a-zA-Z0-9._~-]) out+="$c" ;;
      *) out+="$(printf '%%%02X' "'$c")" ;;
    esac
  done
  printf '%s' "$out"
}

cmd_render() {
  local out="${REPO_ROOT}/${TARGET_REL}"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --out) out="${2:?--out needs a path}"; shift 2 ;;
      *) log_die "unknown option: $1 (see --help)" ;;
    esac
  done

  local sample="${REPO_ROOT}/${SAMPLE_REL}"
  [[ -f "$sample" ]] || log_die "missing ${SAMPLE_REL} — there is no template to render from"

  _read_env_pair
  local user="$RANKING_USER_VALUE" pass="$RANKING_PASS_VALUE"

  local target_rel="$out"
  case "$out" in
    "${REPO_ROOT}/"*) target_rel="${out#"${REPO_ROOT}/"}" ;;
  esac
  local tracked_rc=0
  is_tracked "$target_rel" || tracked_rc=$?
  case "$tracked_rc" in
    0) log_die "refusing to write a credential into ${target_rel}: git tracks that path, so the value would be public — render to the deploy path instead" ;;
    3) log_die "git is unavailable, so the tracked-path check cannot run — refusing to render a credential into an unchecked path" ;;
  esac

  local dir
  dir="$(dirname "$out")"
  [[ -d "$dir" ]] || log_die "refusing to create ${dir} for a credential — render into a directory that exists"

  local tmp
  tmp="$(mktemp "${dir}/.cms.ranking.XXXXXX")"
  # One pass over the template: the two credential keys are replaced where they stand, so every
  # other setting and comment the template carries survives into the deploy artifact.
  USER_VALUE="$(toml_escape "$user")" PASS_VALUE="$(toml_escape "$pass")" awk '
    /^[[:space:]]*username[[:space:]]*=/ { sub(/=.*/, "= \"" ENVIRON["USER_VALUE"] "\""); print; next }
    /^[[:space:]]*password[[:space:]]*=/ { sub(/=.*/, "= \"" ENVIRON["PASS_VALUE"] "\""); print; next }
    { print }
  ' "$sample" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$out"
  log_info "ranking credentials rendered to ${out} (user: ${user}; the password is not printed)"
}

# The proxy's side of the same pair. The core config the proxy service reads lists the ranking URLs
# it posts scores to, and the username/password belong in that URL's userinfo — so the file the
# deploy renders has to carry them. The template cannot: it is copied by every deployment, which is
# how a working pair ended up in a public repository (F-102/F-309).
#
# WHY a separate mode rather than a mount: the proxy reads one TOML file, and the value has to be
# there when it starts. This rewrites the ranking URL in the generated core config and refuses when
# the environment cannot supply the pair, so a deploy that cannot authenticate refuses here instead
# of posting scores under a placeholder.
CORE_REL="config/cms.toml"

cmd_render_core() {
  local file="${REPO_ROOT}/${CORE_REL}"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --out) file="${2:?--out needs a path}"; shift 2 ;;
      *) log_die "unknown option: $1 (see --help)" ;;
    esac
  done
  [[ -f "$file" ]] || die_missing_core

  local target_rel="$file"
  case "$file" in
    "${REPO_ROOT}/"*) target_rel="${file#"${REPO_ROOT}/"}" ;;
  esac
  local tracked_rc=0
  is_tracked "$target_rel" || tracked_rc=$?
  case "$tracked_rc" in
    0) log_die "refusing to write a credential into ${target_rel}: git tracks that path, so the value would be public" ;;
    3) log_die "git is unavailable, so the tracked-path check cannot run — refusing to render a credential into an unchecked path" ;;
  esac

  # A core config with no ranking URL has nothing to authenticate: say so and leave it alone,
  # rather than demanding a pair a contest-only deployment does not need.
  if ! grep -qE '^[[:space:]]*rankings[[:space:]]*=' "$file"; then
    log_info "no rankings URL in ${target_rel} — nothing to authenticate"
    return 0
  fi
  if grep -qE '^[[:space:]]*rankings[[:space:]]*=.*[^/]@' "$file"; then
    log_info "the rankings URL in ${target_rel} already carries credentials — left as it is"
    return 0
  fi
  _read_env_pair
  local userinfo
  userinfo="$(_urlencode "$RANKING_USER_VALUE"):$(_urlencode "$RANKING_PASS_VALUE")"

  local dir tmp
  dir="$(dirname "$file")"
  tmp="$(mktemp "${dir}/.cms.core.XXXXXX")"
  # Only the ranking URL is rewritten: every other line of the rendered core config is what the
  # sync just produced and stays byte-identical.
  USERINFO="$userinfo" awk '
    /^[[:space:]]*rankings[[:space:]]*=/ && !done {
      line = $0
      if (match(line, /http:\/\/[^"'"'"' ]+/)) {
        url = substr(line, RSTART, RLENGTH)
        rest = substr(url, 8)
        sub(/^[^\/]*@/, "", rest)
        sub(/^/, "", rest)
        new = "http://" ENVIRON["USERINFO"] "@" rest
        line = substr(line, 1, RSTART - 1) new substr(line, RSTART + RLENGTH)
      }
      print line
      done = 1
      next
    }
    { print }
  ' "$file" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$file"
  log_info "ranking URL in ${target_rel} rendered with the environment's pair (the password is not printed)"
}

die_missing_core() {
  log_die "no ${CORE_REL} to render — run the config sync that writes it first"
}

cmd_generate() {
  command -v openssl >/dev/null 2>&1 || log_die "openssl is required to generate a ranking credential"
  local user="${CMS_RANKING_USERNAME:-cms-ranking}" pass
  pass="$(openssl rand -base64 24 | tr -dc 'a-zA-Z0-9' | head -c 24)"
  (( ${#pass} >= MIN_PASSWORD_LENGTH )) || log_die "generated password is shorter than ${MIN_PASSWORD_LENGTH} characters"
  # One write, so a caller that stops reading early cannot truncate the pair: a half-printed
  # credential is worse than none, because it looks like one.
  printf '# Ranking credential — export both, then run: scripts/__ranking_credentials.sh render\nCMS_RANKING_USERNAME=%s\nCMS_RANKING_PASSWORD=%s\n' \
    "$user" "$pass"
}

case "${1:-}" in
  render)        shift; cmd_render "$@" ;;
  render-core)   shift; cmd_render_core "$@" ;;
  check)    shift; cmd_check "$@" ;;
  generate) shift; cmd_generate ;;
  --help|-h|help) usage ;;
  "")       usage; exit 1 ;;
  *)        log_die "unknown mode: $1 (expected render, check or generate — see --help)" ;;
esac
