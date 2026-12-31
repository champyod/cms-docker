#!/usr/bin/env bash
# tests/test_image_pinning.sh — a deploy resolves an immutable image, or it does not deploy.
#
# The defect (F-301, F-302): every first-party image was selected by `${IMG_TAG}` defaulting to the
# branch name, so with nothing set a host deployed a tag the next push moves — and no signature was
# checked before the pull. The registry does publish one immutable `sha-<commit>` tag per build, so
# the mutable default was a choice, not a constraint.
#
# Asserted at three levels: the compose files (no mutable default anywhere), the gate (a mutable
# ref is refused with a named reason and an immutable one passes), and the pull path (the gate runs
# before anything is fetched).
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
VERIFY="${REPO_ROOT}/scripts/__verify_images.sh"
MAKEFILE="${REPO_ROOT}/Makefile"
CI="${REPO_ROOT}/.github/workflows/ci.yml"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/image-pinning.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

SHA="0123456789abcdef0123456789abcdef01234567"
DIGEST="sha256:1111111111111111111111111111111111111111111111111111111111111111"
COMPOSE_PROFILES="--profile core --profile admin --profile contest --profile worker --profile monitor"

printf '\n== no compose file defaults to a branch tag ==\n'
if grep -rn -e ':-major-admin-panel}' "${REPO_ROOT}"/docker-compose*.yml >/dev/null 2>&1; then
  no "no first-party image falls back to the branch tag"
else
  ok "no first-party image falls back to the branch tag"
fi
first_party_lines="$(grep -rhoE 'image: ghcr\.io/champyod/[^[:space:]]+' "${REPO_ROOT}"/docker-compose*.yml | sort -u)"
if [[ -z "${first_party_lines}" ]]; then
  no "the compose files still declare first-party images"
else
  ok "the compose files still declare first-party images ($(printf '%s\n' "${first_party_lines}" | wc -l | tr -d ' ') distinct)"
fi
unpinned_count="$(grep -cE 'image: ghcr\.io/champyod/[^[:space:]]*\$\{IMG_TAG:-unpinned\}' <<<"${first_party_lines}" || true)"
total_first_party="$(wc -l <<<"${first_party_lines}" | tr -d ' ')"
if [[ "${unpinned_count}" -eq "${total_first_party}" ]]; then
  ok "every first-party image defaults to the unpinned sentinel, not to a deployable tag"
else
  no "every first-party image defaults to the unpinned sentinel (${unpinned_count}/${total_first_party})"
fi

printf '\n== the rendered compose resolves the ref it is given ==\n'
render_images() { # <env assignments...>
  ( cd "${REPO_ROOT}" && env -u IMG_TAG "$@" docker compose --env-file /dev/null -f docker-compose.yml ${COMPOSE_PROFILES} config --images 2>/dev/null )
}
OUT="$(render_images)"
if [[ -z "${OUT}" ]]; then
  no "the compose file renders an image list"
else
  ok "the compose file renders an image list"
fi
if [[ -n "${OUT}" ]] && ! grep -qE ':major-admin-panel$' <<<"${OUT}"; then
  ok "no rendered image resolves to the branch tag when IMG_TAG is unset"
else
  no "no rendered image resolves to the branch tag when IMG_TAG is unset"
fi
if [[ -n "${OUT}" ]] && [[ "$(grep -cE '^ghcr\.io/champyod/.*:unpinned$' <<<"${OUT}" || true)" -gt 0 ]]; then
  ok "an unset IMG_TAG renders the sentinel, which no build publishes"
else
  no "an unset IMG_TAG renders the sentinel, which no build publishes"
fi
OUT_PINNED="$(render_images IMG_TAG="sha-${SHA}")"
if [[ -n "${OUT_PINNED}" ]] && [[ "$(grep -cE ":sha-${SHA}\$" <<<"${OUT_PINNED}" || true)" -gt 0 ]] \
  && ! grep -qE ':unpinned$' <<<"${OUT_PINNED}"; then
  ok "a sha-<commit> IMG_TAG is carried into every first-party image"
else
  no "a sha-<commit> IMG_TAG is carried into every first-party image"
fi

printf '\n== a mutable ref is refused before anything is pulled ==\n'
# CMS_SKIP_IMAGE_VERIFY is the documented emergency switch for the *signature*. It is set here on
# purpose: the ref check runs before it, so exit 0 below proves the ref itself passed, and nothing
# touches the network. A mutable ref must still fail with the switch set.
gate() { # <ref...>; prints the gate's output, returns its status
  CMS_SKIP_IMAGE_VERIFY=1 bash "${VERIFY}" "$@" 2>&1
}
for mutable in "ghcr.io/champyod/cms-docker-core:major-admin-panel" \
               "ghcr.io/champyod/cms-docker-core:latest" \
               "ghcr.io/champyod/cms-docker-core:unpinned" \
               "ghcr.io/champyod/cms-docker-core" \
               "ghcr.io/champyod/cms-docker-core:v1.2.3"; do
  OUT_M="$(gate "${mutable}")"; RC=$?
  if [[ "$RC" -ne 5 ]]; then
    no "the gate refuses ${mutable} with the mutable-ref reason (rc ${RC})"
  elif ! grep -qF 'reason=mutable-ref' <<<"${OUT_M}"; then
    no "the gate names the reason for ${mutable}"
  elif ! grep -qF 'IMG_TAG' <<<"${OUT_M}"; then
    no "the gate names the fix for ${mutable}"
  else
    ok "the gate refuses ${mutable} and names the reason and the fix"
  fi
done
if gate "ghcr.io/champyod/cms-docker-core:sha-${SHA}" >/dev/null 2>&1; then
  ok "a sha-<commit> ref passes the ref gate"
else
  no "a sha-<commit> ref passes the ref gate ($(gate "ghcr.io/champyod/cms-docker-core:sha-${SHA}" | head -2 | tr '\n' ' '))"
fi
if gate "ghcr.io/champyod/cms-docker-core:v1.2.3@${DIGEST}" >/dev/null 2>&1; then
  ok "a @sha256: digest ref passes the ref gate"
else
  no "a @sha256: digest ref passes the ref gate ($(gate "ghcr.io/champyod/cms-docker-core:v1.2.3@${DIGEST}" | head -2 | tr '\n' ' '))"
fi
if gate "postgres:16-alpine" >/dev/null 2>&1; then
  ok "an upstream image is not held to this repository's tag scheme"
else
  no "an upstream image is not held to this repository's tag scheme"
fi

printf '\n== the signature check runs as part of pull ==\n'
PULL_RECIPE="$(awk '/^pull: /{f=1} f{print} f&&/^$/{exit}' "${MAKEFILE}")"
if grep -qF 'scripts/__verify_images.sh' <<<"${PULL_RECIPE}"; then
  ok "make pull runs the image gate"
else
  no "make pull runs the image gate"
fi
if [[ "$(grep -n 'verify_images' <<<"${PULL_RECIPE}" | head -1 | cut -d: -f1)" -lt "$(grep -n ' pull ' <<<"${PULL_RECIPE}" | head -1 | cut -d: -f1)" ]]; then
  ok "the gate runs before the pull, not after it"
else
  no "the gate runs before the pull, not after it"
fi
if grep -qF 'scripts/__verify_images.sh' <<<"$(awk '/^registry-up:/{f=1} f{print} f&&/^$/{exit}' "${MAKEFILE}")"; then
  ok "the registry-declared services are gated too"
else
  no "the registry-declared services are gated too"
fi
if grep -qE 'cosign verify' "${VERIFY}"; then
  ok "the gate still verifies signatures, not only names"
else
  no "the gate still verifies signatures, not only names"
fi
if grep -qE 'type=sha,format=long' "${CI}"; then
  ok "CI publishes the sha-<commit> tag the deploy refs"
else
  no "CI publishes the sha-<commit> tag the deploy refs"
fi

printf '\n== no script fabricates a movable tag ==\n'
# The compose files were only half the leak: the renderers that write a compose file, a scan list
# or a smoke-run image all carried the branch tag as their fallback, so an unset selector became a
# deployable name without any compose file saying so.
FALLBACK_NEEDLE='IMG_TAG:-'"major-admin-panel"
if git -C "${REPO_ROOT}" grep -qF -e "${FALLBACK_NEEDLE}" -- scripts docker-compose.yml docker-compose.*.yml 2>/dev/null; then
  no "no script falls back to the branch tag ($(git -C "${REPO_ROOT}" grep -nF -e "${FALLBACK_NEEDLE}" -- scripts docker-compose.yml docker-compose.*.yml | head -3 | tr '\n' ' '))"
else
  ok "no script falls back to the branch tag"
fi
# The config sync runs in Rust now, so the renderer that writes the registry compose is the
# Rust base-compose writer; the three shell renderers stay on the shell path.
for renderer in backend/crates/cms-config/src/base_compose.rs scripts/__preflight.sh scripts/__render_expose.sh scripts/__smoke-test.sh; do
  if grep -qF 'IMG_TAG:-unpinned' "${REPO_ROOT}/${renderer}"; then
    ok "${renderer} resolves an unset selector to the sentinel"
  else
    no "${renderer} resolves an unset selector to the sentinel"
  fi
done
if grep -qE 'major-admin-panel' "${REPO_ROOT}/scripts/__image_scan.sh"; then
  no "the scan list carries no branch tag at all"
else
  ok "the scan list carries no branch tag at all (it never had a fallback, only the comment)"
fi

printf '\n== the renderers emit the sentinel when nothing is selected ==\n'
# The expose renderer is driven for real: it is the one script that writes an image line into a
# compose file, so the sentinel has to appear in what it writes, not only in its source.
EXPOSE_SB="${WORK}/expose-sandbox"
mkdir -p "${EXPOSE_SB}/scripts"
cp "${REPO_ROOT}/scripts/__render_expose.sh" "${EXPOSE_SB}/scripts/"
printf 'INNER_IP=10.9.9.5\nADMIN_NEXT_BIND_IP=127.0.0.1\n' > "${EXPOSE_SB}/.env"
if ( cd "${EXPOSE_SB}" && env -u IMG_TAG bash scripts/__render_expose.sh >/dev/null 2>&1 ); then
  ok "the expose renderer runs with no selector set"
else
  no "the expose renderer runs with no selector set"
fi
EMITTED="$(cat "${EXPOSE_SB}/docker-compose.expose.yml" 2>/dev/null || true)"
if [[ -n "${EMITTED}" ]] && ! grep -qE ':major-admin-panel$' <<<"${EMITTED}"; then
  ok "the rendered override carries no branch tag"
else
  no "the rendered override carries no branch tag"
fi
# The fragment keeps the expression and compose resolves it against .env, so the assertion is what
# compose renders — the image list a deploy reads, not the text of a generated file.
RESOLVED_IMAGES="$( ( cd "${EXPOSE_SB}" && env -u IMG_TAG docker compose -f docker-compose.expose.yml config --images 2>/dev/null ) || true )"
if [[ -n "${RESOLVED_IMAGES}" ]] && [[ "$(grep -cE '^ghcr\.io/champyod/.*:unpinned$' <<<"${RESOLVED_IMAGES}" || true)" -gt 0 ]] \
  && ! grep -qE ':major-admin-panel$' <<<"${RESOLVED_IMAGES}"; then
  ok "compose resolves every first-party image in the override to the sentinel"
else
  no "compose resolves every first-party image in the override to the sentinel (got: $(printf '%s' "${RESOLVED_IMAGES}" | head -2 | tr '\n' ' '))"
fi
printf 'INNER_IP=10.9.9.5\nADMIN_NEXT_BIND_IP=127.0.0.1\nIMG_TAG=sha-%s\n' "${SHA}" > "${EXPOSE_SB}/.env"
( cd "${EXPOSE_SB}" && env -u IMG_TAG bash scripts/__render_expose.sh >/dev/null 2>&1 ) || true
RESOLVED_PINNED="$( ( cd "${EXPOSE_SB}" && env -u IMG_TAG docker compose -f docker-compose.expose.yml config --images 2>/dev/null ) || true )"
if [[ "$(grep -cE ":sha-${SHA}$" <<<"${RESOLVED_PINNED}" || true)" -gt 0 ]] \
  && ! grep -qE ':unpinned$' <<<"${RESOLVED_PINNED}"; then
  ok "a selector the deployment does set still reaches the rendered override"
else
  no "a selector the deployment does set still reaches the rendered override (got: $(printf '%s' "${RESOLVED_PINNED}" | head -2 | tr '\n' ' '))"
fi

# The preflight row and the generated-registry line are expressions, so they are evaluated here
# rather than described: both are what a run without IMG_TAG would build.
PREFLIGHT_IMAGE_LINE="$(grep -E '^  local worker_image=' "${REPO_ROOT}/scripts/__preflight.sh" | head -1 | sed -e 's/^  local //')"
WORKER_IMAGE="$( unset IMG_TAG; eval "${PREFLIGHT_IMAGE_LINE}"; printf '%s' "${worker_image:-}" )"
if [[ "${WORKER_IMAGE}" == "ghcr.io/champyod/cms-docker-worker:unpinned" ]]; then
  ok "the preflight worker-image check resolves to the sentinel, not to a movable tag"
else
  no "the preflight worker-image check resolves to the sentinel (got: ${WORKER_IMAGE:-none})"
fi
# The escape matters: the generated file must carry the expression for compose to resolve against
# the deployment's .env, so the sync writes `\${IMG_TAG:-unpinned}` and never a resolved tag.
# The sync is the Rust writer now; its default image line lives in base_compose.rs.
if grep -qF 'ghcr.io/champyod/cms-docker-core:${IMG_TAG:-unpinned}' "${REPO_ROOT}/backend/crates/cms-config/src/base_compose.rs"; then
  ok "the generated registry compose is written with the sentinel fallback, unresolved"
else
  no "the generated registry compose is written with the sentinel fallback, unresolved (got: $(grep -n 'ghcr.io/champyod/cms-docker-core' "${REPO_ROOT}/backend/crates/cms-config/src/base_compose.rs" | cut -c1-150))"
fi

printf '\n== a fresh config seed cannot select a movable ref ==\n'
# F-9002: the compose sentinel was only half the fix. The seed an operator copies was still the
# branch tag, so a first deploy had a name its publisher can move selected before any gate could
# refuse it. The seed must be the sentinel no build publishes, and a deploy selecting it must still
# be refused with a named reason.
SEED_IMG_TAG="$(sed -nE 's/^IMG_TAG[[:space:]]*=[[:space:]]*"([^"]*)".*/\1/p' "${REPO_ROOT}/config.toml.example" | head -1)"
if [[ "${SEED_IMG_TAG}" == "unpinned" ]]; then
  ok "config.toml.example seeds the sentinel no build publishes (${SEED_IMG_TAG})"
else
  no "config.toml.example seeds the sentinel (got: ${SEED_IMG_TAG:-missing})"
fi
if [[ -z "${SEED_IMG_TAG}" ]] || grep -qF -- "${SEED_IMG_TAG}" "${CI}" 2>/dev/null; then
  no "the seeded value is not a name a build publishes"
else
  ok "the seeded value is not a name a build publishes"
fi
SEED_REF="ghcr.io/champyod/cms-docker-core:${SEED_IMG_TAG:-unset}"
OUT_SEED="$(gate "${SEED_REF}")"; RC_SEED=$?
if [[ "${RC_SEED}" -ne 5 ]]; then
  no "a deploy selecting the seeded ref is refused with the mutable-ref reason (rc ${RC_SEED})"
elif ! grep -qF 'reason=mutable-ref' <<<"${OUT_SEED}"; then
  no "the refusal of the seeded ref names its reason"
else
  ok "a deploy selecting the seeded ref (${SEED_REF}) is refused and names the reason"
fi

printf '\n== every img deploy records the digest it resolved ==\n'
# F-9002's second half: what a deploy resolved has to be provable afterwards. Each stack's img
# branch writes one tag -> repository-digest record beside the commit, outside the tracked tree.
RECORDER="${REPO_ROOT}/scripts/__record_deploy_digest.sh"
if [[ -x "${RECORDER}" ]]; then
  ok "scripts/__record_deploy_digest.sh exists and is executable"
else
  no "scripts/__record_deploy_digest.sh exists and is executable"
fi
declare -A deploy_marker=(
  [core]='up -d --no-build'
  [admin]='scripts/__admin_panel_deploy.sh'
  [contest]='up -d --no-build'
  [worker]='scripts/__worker_tui.sh deploy all'
  [infra]='up -d --no-build'
)
for stack in core admin contest worker infra; do
  block="$(awk -v start="^${stack}: expose" '$0 ~ start {f=1} f {print} f && /^$/ {exit}' "${MAKEFILE}")"
  rec_line="$(grep -n 'scripts/__record_deploy_digest.sh' <<<"${block}" | head -1 | cut -d: -f1)"
  if [[ -z "${block}" ]]; then
    no "make ${stack} has a recipe to inspect"
  elif [[ -z "${rec_line}" ]]; then
    no "make ${stack} records the digests its deploy resolved"
  elif ! grep -qF "scripts/__record_deploy_digest.sh ${stack} " <<<"${block}"; then
    no "make ${stack} names its own stack in the record"
  else
    ok "make ${stack} records the digests its deploy resolved"
  fi
  deploy_line="$(grep -nF -- "${deploy_marker[${stack}]}" <<<"${block}" | head -1 | cut -d: -f1)"
  if [[ -z "${rec_line}" || -z "${deploy_line}" ]]; then
    no "make ${stack} records after its deploy, not before"
  elif [[ "${rec_line}" -gt "${deploy_line}" ]]; then
    ok "make ${stack} records after its deploy, not before"
  else
    no "make ${stack} records after its deploy, not before"
  fi
done
RECORD_SB="${WORK}/record-sandbox"
mkdir -p "${RECORD_SB}/scripts/__lib" "${RECORD_SB}/bin"
cp "${RECORDER}" "${RECORD_SB}/scripts/"
cp "${REPO_ROOT}/scripts/__lib/common.sh" "${RECORD_SB}/scripts/__lib/"
git -C "${RECORD_SB}" init -q
git -C "${RECORD_SB}" -c user.name=test -c user.email=test@example.invalid commit -q --allow-empty -m base
cat > "${RECORD_SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
[[ "$1" == "image" && "$2" == "inspect" ]] || exit 1
case "$3" in
  *ghcr.io/champyod*) printf '%s\n' "${STUB_REPO_DIGEST:-}" ;;
esac
STUB
chmod +x "${RECORD_SB}/bin/docker"
RECORD_FILE="${RECORD_SB}/config/generated/deploy-digests.log"
OWN_REF="ghcr.io/champyod/cms-docker-core:sha-${SHA}"
UPSTREAM_REF="postgres:15@${DIGEST}"
RESOLVED_DIGEST="ghcr.io/champyod/cms-docker-core@${DIGEST}"
run_recorder() { # <digest the stub answers>
  ( cd "${RECORD_SB}" && PATH="${RECORD_SB}/bin:${PATH}" STUB_REPO_DIGEST="$1" \
      bash scripts/__record_deploy_digest.sh core "${OWN_REF}" "${UPSTREAM_REF}" 2>&1 )
}
if run_recorder "${RESOLVED_DIGEST}" >/dev/null; then
  ok "the recorder runs against a deployed stack"
else
  no "the recorder runs against a deployed stack ($(run_recorder "${RESOLVED_DIGEST}" | head -2 | tr '\n' ' '))"
fi
if grep -qF "${OWN_REF}=${RESOLVED_DIGEST}" "${RECORD_FILE}" 2>/dev/null; then
  ok "the record maps the selected tag to the repository digest the image store answered"
else
  no "the record maps the selected tag to its repository digest (got: $(head -8 "${RECORD_FILE}" 2>/dev/null | tr '\n' ' '))"
fi
if grep -qF "commit=$(git -C "${RECORD_SB}" rev-parse HEAD)" "${RECORD_FILE}" 2>/dev/null; then
  ok "the record names the commit deployed"
else
  no "the record names the commit deployed"
fi
if grep -qF 'postgres:15' "${RECORD_FILE}" 2>/dev/null; then
  no "an upstream image is not recorded as this repository's own"
else
  ok "an upstream image is not recorded as this repository's own"
fi
if git -C "${REPO_ROOT}" rev-parse --git-dir >/dev/null 2>&1; then
  if git -C "${REPO_ROOT}" check-ignore -q config/generated/deploy-digests.log; then
    ok "the record lands outside the tracked tree"
  else
    no "the record lands outside the tracked tree"
  fi
elif grep -qF 'config/generated/' "${REPO_ROOT}/.gitignore"; then
  # A plain git-archive checkout has no index to ask, so the rule that keeps the record out is read.
  ok "the record lands outside the tracked tree (archive checkout: rule read from .gitignore)"
else
  no "the record lands outside the tracked tree (archive checkout: no rule in .gitignore)"
fi
OUT_UNPROVABLE="$(run_recorder "")"; RC_UNPROVABLE=$?
if [[ "${RC_UNPROVABLE}" -ne 0 ]] && grep -qF 'reason=digest-unresolved' <<<"${OUT_UNPROVABLE}"; then
  ok "an image with no repository digest is refused with a named reason"
else
  no "an image with no repository digest is refused with a named reason (rc ${RC_UNPROVABLE})"
fi
if [[ "$(grep -c '^commit=' "${RECORD_FILE}" 2>/dev/null || true)" -eq 1 ]]; then
  ok "a deploy that cannot be proved writes no record"
else
  no "a deploy that cannot be proved writes no record"
fi


printf '\n== the record and its guard are committed, not just local ==\n'
# The fallback shape is the whole risk: a recorder run as "bash scripts/..." works from a 644 file,
# so its executable guard would fail only in a clean checkout. The commit must carry the mode.
RECORDER_MODE="$(git -C "${REPO_ROOT}" ls-tree HEAD -- scripts/__record_deploy_digest.sh 2>/dev/null | awk '{print $1}')"
if [[ -n "${RECORDER_MODE}" ]]; then
  if [[ "${RECORDER_MODE}" == "100755" ]]; then
    ok "the commit records the recorder as executable (100755)"
  else
    no "the commit records the recorder as executable (got: ${RECORDER_MODE})"
  fi
elif [[ -x "${RECORDER}" ]]; then
  ok "the checkout carries an executable recorder (no git index to ask)"
else
  no "the checkout carries an executable recorder"
fi
# A deploy that fails to come up must never be written down as one that did.
for stack in core contest infra; do
  block="$(awk -v start="^${stack}: expose" '$0 ~ start {f=1} f {print} f && /^$/ {exit}' "${MAKEFILE}")"
  up_line="$(grep -n 'up -d --no-build' <<<"${block}" | head -1 | cut -d: -f1)"
  guard="$(grep -F "${stack} stack did not come up" <<<"${block}")"
  if [[ -z "${up_line}" ]]; then
    no "make ${stack} has an up command to guard"
  elif ! grep -qE 'up -d --no-build \|\| \{' <<<"${block}"; then
    no "make ${stack} stops when its up fails"
  elif [[ -z "${guard}" ]]; then
    no "make ${stack} names the failure that skipped the record"
  else
    ok "make ${stack} stops with a named reason when its up fails"
  fi
  rec_line="$(grep -n 'scripts/__record_deploy_digest.sh' <<<"${block}" | head -1 | cut -d: -f1)"
  guard_line="$(grep -nF "${stack} stack did not come up" <<<"${block}" | head -1 | cut -d: -f1)"
  if [[ -z "${up_line}" || -z "${guard_line}" || -z "${rec_line}" ]]; then
    no "make ${stack} records only after a successful up"
  elif [[ "${up_line}" -lt "${guard_line}" && "${guard_line}" -lt "${rec_line}" ]]; then
    ok "make ${stack} records only after a successful up"
  else
    no "make ${stack} records only after a successful up"
  fi
done
# Driven for real: the core recipe body is executed with a stubbed docker so a failing up is
# observed, not described. A successful run is the control that the recorder is reachable at all.
RECIPE_SB="${WORK}/recipe-sandbox"
mkdir -p "${RECIPE_SB}/scripts/__lib" "${RECIPE_SB}/bin"
cp "${RECORDER}" "${REPO_ROOT}/scripts/__verify_images.sh" "${RECIPE_SB}/scripts/"
cp "${REPO_ROOT}/scripts/__lib/common.sh" "${RECIPE_SB}/scripts/__lib/"
git -C "${RECIPE_SB}" init -q
git -C "${RECIPE_SB}" -c user.name=test -c user.email=test@example.invalid commit -q --allow-empty -m base
cat > "${RECIPE_SB}/bin/docker" <<'STUB'
#!/usr/bin/env bash
if [[ "$1" == "image" && "$2" == "inspect" ]]; then
  printf '%s\n' "${STUB_REPO_DIGEST:-}"
  exit 0
fi
[[ "$1" == "compose" ]] && shift
mode=""
for arg in "$@"; do
  case "$arg" in
    config) mode=config ;;
    pull) mode=pull ;;
    up) mode=up ;;
  esac
done
case "$mode" in
  config) printf '%s\n' "${STUB_IMAGES:-}" ;;
  up) exit "${STUB_UP_RC:-0}" ;;
  *) exit 0 ;;
esac
STUB
chmod +x "${RECIPE_SB}/bin/docker"
CORE_RECIPE="$(awk '/^core: expose$/ {f=1; next} f && /^\t/ {print; next} f {exit}' "${MAKEFILE}")"
CORE_SHELL="$(printf '%s\n' "${CORE_RECIPE}" | sed -e 's/^\t//' -e 's/^@//' -e 's/\$\$/$/g' -e 's/\$(COMPOSE_CMD)/docker/g' -e 's/\$(COMPOSE_FLAGS)/ /g')"
OWN_TAG_REF="ghcr.io/champyod/cms-docker-core:sha-${SHA}"
HARNESS_RECORD="${RECIPE_SB}/config/generated/deploy-digests.log"
run_core_recipe() { # <exit code the stubbed up returns>; prints the recipe's output
  ( cd "${RECIPE_SB}" && PATH="${RECIPE_SB}/bin:${PATH}" DEPLOYMENT_TYPE_OVERRIDE=img \
      CMS_SKIP_IMAGE_VERIFY=1 STUB_IMAGES="${OWN_TAG_REF}" \
      STUB_REPO_DIGEST="ghcr.io/champyod/cms-docker-core@${DIGEST}" STUB_UP_RC="$1" \
      bash -c "${CORE_SHELL}" 2>&1 )
}
if [[ -z "${CORE_SHELL}" ]]; then
  no "the core img recipe was extracted for the failed-up probe"
else
  OUT_UPFAIL="$(run_core_recipe 1)"; RC_UPFAIL=$?
  if [[ "${RC_UPFAIL}" -ne 0 ]]; then
    ok "a failed up aborts the img branch (rc ${RC_UPFAIL})"
  else
    no "a failed up aborts the img branch (rc ${RC_UPFAIL})"
  fi
  if grep -qF 'did not come up — no digest record was written' <<<"${OUT_UPFAIL}"; then
    ok "a failed up is refused with the reason that no record was written"
  else
    no "a failed up is refused with the reason that no record was written"
  fi
  if [[ ! -f "${HARNESS_RECORD}" ]]; then
    ok "a failed up leaves no digest record"
  else
    no "a failed up leaves no digest record (got: $(head -4 "${HARNESS_RECORD}" | tr '\n' ' '))"
  fi
  OUT_UPCONTROL="$(run_core_recipe 0)"; RC_UPCONTROL=$?
  if [[ "${RC_UPCONTROL}" -eq 0 ]] && grep -qF "${OWN_TAG_REF}=ghcr.io/champyod/cms-docker-core@${DIGEST}" "${HARNESS_RECORD}" 2>/dev/null; then
    ok "a successful up still reaches the recorder (control)"
  else
    no "a successful up still reaches the recorder (control, rc ${RC_UPCONTROL})"
  fi
fi


printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
