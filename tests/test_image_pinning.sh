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
  ( cd "${REPO_ROOT}" && env -u IMG_TAG "$@" docker compose -f docker-compose.yml ${COMPOSE_PROFILES} config --images 2>/dev/null )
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
for renderer in scripts/__config_sync.sh scripts/__preflight.sh scripts/__render_expose.sh scripts/__smoke-test.sh; do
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
if grep -qF 'image: ghcr.io/champyod/cms-docker-core:\${IMG_TAG:-unpinned}' "${REPO_ROOT}/scripts/__config_sync.sh"; then
  ok "the generated registry compose is written with the sentinel fallback, unresolved"
else
  no "the generated registry compose is written with the sentinel fallback, unresolved (got: $(grep -n 'image_line="    image: ghcr.io/champyod' "${REPO_ROOT}/scripts/__config_sync.sh" | cut -c1-150))"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
