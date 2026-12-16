#!/usr/bin/env bash
# tests/test_ranking_credential_removal.sh — no ranking credential is tracked or shipped.
#
# The defect (F-102, F-309): the live username/password pair was committed in
# config/cms.ranking.toml and shipped as the default in config/cms.ranking.sample.toml, the
# template every deploy copies. The values are quoted redacted here on purpose — a test that
# spells the credential out would publish it again, which is the defect it guards.
#
# Asserted at three levels: the tracked tree (no literal anywhere), the template (carries no
# credential, so a fresh deploy has none), and the renderer that replaces both (refuses every
# weak or placeholder pair, and refuses to write a credential into a git-tracked path).
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
RENDERER="${REPO_ROOT}/scripts/__ranking_credentials.sh"
# The rotation is the Rust `cms-secrets` binary now (R.7.4.3.3); `ROTATE` names the shell script
# only while it is still shipped, so the audit rows compare against the binary either way.
ROTATE="${REPO_ROOT}/scripts/__secrets-rotate.sh"
SECRETS_BIN="${REPO_ROOT}/backend/target/debug/cms-secrets"
SECRETS_SRC="${REPO_ROOT}/backend/crates/cms-cli/src/secrets.rs"
SAMPLE="${REPO_ROOT}/config/cms.ranking.sample.toml"
RENDERED="${REPO_ROOT}/config/cms.ranking.toml"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ranking-cred.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

# Assembled, never written out whole: the needles must not be searchable text in this file.
USER_NEEDLE="$(printf '%s%s' 'usern' '4me')"
PASS_NEEDLE="$(printf '%s%s' 'pass' 'w0rd')"

usable_password() { printf '%s%s' 'Rt7-areYou' 'Serious-2026'; }

printf '\n== no ranking credential is tracked ==\n'
# The ranking pair is what this leaf owns. Two core templates still carry the same pair inside a
# ranking URL and are owned elsewhere (reported to the captain, not fixed here), so the residual is
# named exactly: any *additional* carrier fails this suite, and fixing those two also fails it until
# the list below is emptied.
KNOWN_CARRIERS="config/cms.sample.toml config/cms.conf.sample"
carriers="$(git -C "${REPO_ROOT}" grep -lF -e "${PASS_NEEDLE}" -- 'config/*' 'config/**' 'docker-compose*.yml' Makefile 2>/dev/null | sort | tr '\n' ' ' | sed -e 's/ $//')"
if [[ -z "${carriers}" ]]; then
  ok "no tracked config, compose file or Makefile carries the committed ranking password"
elif [[ "${carriers}" == "config/cms.conf.sample config/cms.sample.toml" ]]; then
  ok "only the two core templates named as the residual carry the pair (${carriers})"
else
  no "only the two core templates named as the residual carry the pair (found: ${carriers:-none}; expected: ${KNOWN_CARRIERS})"
fi
if git -C "${REPO_ROOT}" grep -qF -e "${USER_NEEDLE}" -- config/cms.ranking.toml config/cms.ranking.sample.toml 2>/dev/null; then
  no "the ranking config pair carries neither the committed username nor its password"
else
  ok "the ranking config pair carries neither the committed username nor its password"
fi
# The historic default is in the Rust weak-secret list now (cms-cli `secrets.rs`); the shell script
# stays the source while it is still shipped.
weak_source="${SECRETS_SRC}"
[[ -f "${ROTATE}" ]] && weak_source="${ROTATE}"
if grep -qF -e "${PASS_NEEDLE}" "${weak_source}"; then
  ok "the rotation still recognises the historic default as weak"
else
  no "the rotation still recognises the historic default as weak"
fi
if git -C "${REPO_ROOT}" ls-files --error-unmatch -- config/cms.ranking.toml >/dev/null 2>&1; then
  no "the live ranking config is not tracked (a rendered credential is a deploy artifact)"
else
  ok "the live ranking config is not tracked (a rendered credential is a deploy artifact)"
fi

printf '\n== the template ships no credential ==\n'
sample_user="$(sed -n 's/^[[:space:]]*username[[:space:]]*=[[:space:]]*"\(.*\)".*$/\1/p' "${SAMPLE}" | head -1)"
sample_pass="$(sed -n 's/^[[:space:]]*password[[:space:]]*=[[:space:]]*"\(.*\)".*$/\1/p' "${SAMPLE}" | head -1)"
if [[ -z "${sample_pass}" && -z "${sample_user}" ]]; then
  ok "the sample's username and password are empty"
else
  no "the sample's username and password are empty (username set: $([[ -n "${sample_user}" ]] && echo yes || echo no), password set: $([[ -n "${sample_pass}" ]] && echo yes || echo no))"
fi
if bash "${RENDERER}" check "${SAMPLE}" >/dev/null 2>&1; then
  no "the renderer reports no credential in the sample"
else
  ok "the renderer reports no credential in the sample"
fi

printf '\n== the renderer refuses anything that is not a credential ==\n'
OUT_FILE="${WORK}/rendered.toml"
for case_name in unset_user unset_password empty_password placeholder short equals_username; do
  case "${case_name}" in
    unset_user)        env -u CMS_RANKING_USERNAME CMS_RANKING_PASSWORD="$(usable_password)" bash "${RENDERER}" render --out "${OUT_FILE}" ;;
    unset_password)    env -u CMS_RANKING_PASSWORD CMS_RANKING_USERNAME=grader bash "${RENDERER}" render --out "${OUT_FILE}" ;;
    empty_password)    CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD= bash "${RENDERER}" render --out "${OUT_FILE}" ;;
    placeholder)       CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD=CHANGE_ME_ranking bash "${RENDERER}" render --out "${OUT_FILE}" ;;
    short)             CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD=abc123 bash "${RENDERER}" render --out "${OUT_FILE}" ;;
    equals_username)   CMS_RANKING_USERNAME=grader-account CMS_RANKING_PASSWORD=grader-account bash "${RENDERER}" render --out "${OUT_FILE}" ;;
  esac >/dev/null 2>&1
  rc=$?
  if [[ "$rc" -eq 0 ]]; then
    no "${case_name} is refused"
  elif [[ -f "${OUT_FILE}" ]]; then
    no "${case_name} leaves no rendered file behind"
  else
    ok "${case_name} is refused and writes nothing"
  fi
done

printf '\n== the renderer writes a real credential where it may ==\n'
if CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD="$(usable_password)" \
     bash "${RENDERER}" render --out "${OUT_FILE}" >/dev/null 2>&1; then
  ok "a strong pair renders"
else
  no "a strong pair renders"
fi
rendered_pass="$(sed -n 's/^[[:space:]]*password[[:space:]]*=[[:space:]]*"\(.*\)".*$/\1/p' "${OUT_FILE}" | head -1)"
rendered_user="$(sed -n 's/^[[:space:]]*username[[:space:]]*=[[:space:]]*"\(.*\)".*$/\1/p' "${OUT_FILE}" | head -1)"
if [[ "${rendered_pass}" == "$(usable_password)" && "${rendered_user}" == "grader" ]]; then
  ok "the rendered file carries the environment's pair"
else
  no "the rendered file carries the environment's pair"
fi
if [[ "${rendered_pass}" != "${PASS_NEEDLE}" ]]; then
  ok "the rendered password is not the committed default"
else
  no "the rendered password is not the committed default"
fi
if [[ "$(stat -c '%a' "${OUT_FILE}" 2>/dev/null || stat -f '%Lp' "${OUT_FILE}")" == "600" ]]; then
  ok "the rendered credential file is 0600"
else
  no "the rendered credential file is 0600 (got $(stat -c '%a' "${OUT_FILE}" 2>/dev/null || stat -f '%Lp' "${OUT_FILE}"))"
fi
if grep -qF 'realm_name = "Scoreboard"' "${OUT_FILE}"; then
  ok "the rest of the template survives the render"
else
  no "the rest of the template survives the render"
fi
before="$(sha256sum "${SAMPLE}" | cut -d' ' -f1)"
if CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD="$(usable_password)" \
     bash "${RENDERER}" render --out "${SAMPLE}" >/dev/null 2>&1; then
  no "a git-tracked target is refused"
else
  ok "a git-tracked target is refused"
fi
after="$(sha256sum "${SAMPLE}" | cut -d' ' -f1)"
if [[ "${before}" == "${after}" ]]; then
  ok "the refused tracked template is untouched"
else
  no "the refused tracked template is untouched"
fi

printf '\n== the rotation script checks the pair ==\n'
# The audit is driven in a sandbox: a copy of the two scripts and the template, so the weak and
# strong rows can both be produced without ever writing a credential into this repository.
make_sandbox() { # <dir>
  local dir="$1"
  rm -rf "${dir}"
  mkdir -p "${dir}/scripts" "${dir}/config"
  [[ -f "${ROTATE}" ]] && cp "${ROTATE}" "${dir}/scripts/"
  cp "${RENDERER}" "${dir}/scripts/"
  cp -r "${REPO_ROOT}/scripts/__lib" "${dir}/scripts/"
  cp "${SAMPLE}" "${dir}/config/"
}
# The audit is answered by Rust: `cms-secrets --audit` in the sandbox tree, `CMS_REPO_ROOT` pinned
# to it. The binary is built when missing, as the other Rust suites do.
audit_sandbox() { # <dir> ; prints the audit's stdout+stderr
  if [[ ! -x "${SECRETS_BIN}" ]]; then
    ( cd "${REPO_ROOT}/backend" && cargo build -q -p cms-cli --bin cms-secrets ) || return 1
  fi
  ( cd "$1" && CMS_REPO_ROOT="$1" "${SECRETS_BIN}" --audit 2>&1 )
}
weak_tree="${WORK}/weak-tree"
make_sandbox "${weak_tree}"
sed -e "s|^username = .*|username = \"${USER_NEEDLE}\"|" -e "s|^password = .*|password = \"${PASS_NEEDLE}\"|" \
  "${SAMPLE}" > "${weak_tree}/config/cms.ranking.toml"
OUT="$(audit_sandbox "${weak_tree}")"
if grep -q 'WEAK: ranking credential in config/cms.ranking.toml' <<<"${OUT}"; then
  ok "the audit flags a committed default in the rendered file"
else
  no "the audit flags a committed default in the rendered file (got: $(grep -i 'ranking' <<<"${OUT}" | tr '\n' ' '))"
fi
if grep -q 'Audit complete:' <<<"${OUT}"; then
  ok "the audit reaches its summary instead of stopping at the first row"
else
  no "the audit reaches its summary instead of stopping at the first row"
fi
strong_tree="${WORK}/strong-tree"
make_sandbox "${strong_tree}"
sed -e "s|^username = .*|username = \"grader\"|" -e "s|^password = .*|password = \"$(usable_password)\"|" \
  "${SAMPLE}" > "${strong_tree}/config/cms.ranking.toml"
OUT="$(audit_sandbox "${strong_tree}")"
if grep -q 'OK:   ranking credential in config/cms.ranking.toml' <<<"${OUT}"; then
  ok "the audit accepts a real rendered pair"
else
  no "the audit accepts a real rendered pair (got: $(grep -i 'ranking' <<<"${OUT}" | tr '\n' ' '))"
fi
shipped_tree="${WORK}/shipped-tree"
make_sandbox "${shipped_tree}"
sed -e "s|^username = .*|username = \"${USER_NEEDLE}\"|" -e "s|^password = .*|password = \"${PASS_NEEDLE}\"|" \
  "${SAMPLE}" > "${shipped_tree}/config/cms.ranking.sample.toml"
OUT="$(audit_sandbox "${shipped_tree}")"
if grep -q 'WEAK: config/cms.ranking.sample.toml ships a password' <<<"${OUT}"; then
  ok "the audit fails a template that ships a credential"
else
  no "the audit fails a template that ships a credential (got: $(grep -i 'sample' <<<"${OUT}" | tr '\n' ' '))"
fi

printf '\n== a fresh deploy from the sample has no default password ==\n'
fresh_tree="${WORK}/fresh-tree"
make_sandbox "${fresh_tree}"
if ( cd "${fresh_tree}" && CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD="$(usable_password)" \
       bash scripts/__ranking_credentials.sh render >/dev/null 2>&1 ); then
  fresh_pass="$(sed -n 's/^[[:space:]]*password[[:space:]]*=[[:space:]]*"\(.*\)".*$/\1/p' "${fresh_tree}/config/cms.ranking.toml" | head -1)"
  if [[ -n "${fresh_pass}" && "${fresh_pass}" != "${PASS_NEEDLE}" && "${fresh_pass}" == "$(usable_password)" ]]; then
    ok "the deploy path renders the environment's pair, never the template's default"
  else
    no "the deploy path renders the environment's pair"
  fi
else
  no "the deploy path renders a config from the sample and the environment"
fi
# Captured before it is read: `generate | grep -q` closes the pipe on the first match, and the
# generator then dies of SIGPIPE mid-print — a test that raced the writer proved nothing.
GENERATED="$(bash "${RENDERER}" generate 2>/dev/null)"
if grep -q '^CMS_RANKING_PASSWORD=' <<<"${GENERATED}" && grep -q '^CMS_RANKING_USERNAME=' <<<"${GENERATED}"; then
  ok "the rotation path can generate a fresh pair"
else
  no "the rotation path can generate a fresh pair"
fi

printf '\n== the core config samples carry no pair in the ranking URL ==\n'
# The proxy posts scores to the URL this line holds, so a userinfo pair here is a working credential
# in every deployment — the server-side file L18 cleaned was only half of the pair (F-102/F-309).
for sample in config/cms.sample.toml config/cms.conf.sample; do
  ranking_line="$(grep -E 'rankings"?[[:space:]]*[:=]' "${REPO_ROOT}/${sample}" | head -1)"
  if [[ -z "${ranking_line}" ]]; then
    no "${sample} still lists a ranking URL to check"
  elif grep -qE '@' <<<"${ranking_line}"; then
    no "${sample}: the ranking URL carries no credential (got: ${ranking_line})"
  else
    ok "${sample}: the ranking URL carries no credential"
  fi
  if grep -qF -e "${PASS_NEEDLE}" "${REPO_ROOT}/${sample}"; then
    no "${sample} carries the committed password"
  else
    ok "${sample} carries neither half of the committed pair"
  fi
done

printf '\n== the deploy renders the pair into that URL, or refuses ==\n'
CORE_FILE="${WORK}/cms.toml"
write_core() { printf '[proxy_service]\nrankings = ["http://cms-ranking-web-server:8890/"]\n' > "${CORE_FILE}"; }
write_core
if env -u CMS_RANKING_USERNAME -u CMS_RANKING_PASSWORD bash "${RENDERER}" render-core --out "${CORE_FILE}" >/dev/null 2>&1; then
  no "render-core refuses to run without the pair"
else
  ok "render-core refuses to run without the pair"
fi
if grep -qE 'rankings = \["http://cms-ranking-web-server:8890/"\]' "${CORE_FILE}"; then
  ok "a refused render leaves the core config untouched"
else
  no "a refused render leaves the core config untouched"
fi
if CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD="$(usable_password)" \
     bash "${RENDERER}" render-core --out "${CORE_FILE}" >/dev/null 2>&1; then
  ok "render-core writes the pair when it is given one"
else
  no "render-core writes the pair when it is given one"
fi
core_line="$(grep -E 'rankings[[:space:]]*=' "${CORE_FILE}" | head -1)"
if [[ "${core_line}" == *"http://grader:$(usable_password)@cms-ranking-web-server:8890/"* ]]; then
  ok "the rendered ranking URL carries the environment's pair"
else
  no "the rendered ranking URL carries the environment's pair (got: ${core_line})"
fi
if [[ "${core_line}" != *"${PASS_NEEDLE}"* ]]; then
  ok "the rendered URL is not the committed default"
else
  no "the rendered URL is not the committed default"
fi
write_core
CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD='p@ss/word:1234' \
  bash "${RENDERER}" render-core --out "${CORE_FILE}" >/dev/null 2>&1 || true
if grep -qF 'p%40ss%2Fword%3A1234@cms-ranking-web-server' "${CORE_FILE}"; then
  ok "a password with URL delimiters is percent-encoded, not spliced into the host"
else
  no "a password with URL delimiters is percent-encoded (got: $(grep -E 'rankings' "${CORE_FILE}" | head -1))"
fi
write_core
if CMSS_RANKING_UNSET=1 env -u CMS_RANKING_USERNAME -u CMS_RANKING_PASSWORD \
     bash "${RENDERER}" render-core --out "${REPO_ROOT}/config/cms.sample.toml" >/dev/null 2>&1; then
  no "render-core refuses a git-tracked target"
else
  ok "render-core refuses a git-tracked target"
fi
printf '[core]\nCMS_DOMAIN = "cms.example.org"\n' > "${CORE_FILE}"
if CMS_RANKING_USERNAME=grader CMS_RANKING_PASSWORD="$(usable_password)" \
     bash "${RENDERER}" render-core --out "${CORE_FILE}" >/dev/null 2>&1; then
  ok "a core config with no ranking URL is left alone rather than demanding a pair"
else
  no "a core config with no ranking URL is left alone rather than demanding a pair"
fi
# The sync is the Rust binary now: the render-core relay lives in the Rust sync flow.
if grep -qF '"render-core"' "${REPO_ROOT}/backend/crates/cms-config/src/sync_flow_after.rs"; then
  ok "the config sync runs the proxy-side render"
else
  no "the config sync runs the proxy-side render"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
