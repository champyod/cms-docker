#!/usr/bin/env bash
# scripts/__record_deploy_digest.sh — write down the image digests an img deploy resolved.
#
# WHY (F-9002): the deploy selected its own images by a mutable tag and recorded nothing, so the
# image a host ran could not be proved afterwards — the same `major-admin-panel` tag answered three
# different core digests inside seven minutes. This writes the ref each image was selected by beside
# the repository digest the local image store resolved for it, and beside the commit that deployed.
# The file lives under config/generated/, which .gitignore excludes, so the record never enters the
# tree and a config sync cannot publish it.
#
# Usage: scripts/__record_deploy_digest.sh <stack> <image-ref> [<image-ref>...]
#   Refs are the same list this deploy passed to scripts/__verify_images.sh, so the record names
#   exactly what the gate admitted. Upstream images (postgres, redis, ...) are not this repository's
#   to resolve and are skipped.
#
# One record per deploy is appended to config/generated/deploy-digests.log:
#   recorded_at=<UTC ISO 8601>
#   stack=<stack>
#   mode=img
#   commit=<full sha>
#   branch=<ref or ->
#   tree=<clean|dirty>
#   <image-ref>=<repository-digest>
#
# Exit codes:
#   0  every first-party image resolved and the record was written
#   2  no image ref is ours, so the deploy has nothing to name
#   3  the checkout has no commit to name
#   4  a first-party image has no repository digest, so the deploy cannot be proved
#   5  the record file cannot be written

set -euo pipefail

cd "$(dirname "$0")/.."

# WHY the source is strict: this script is what makes a deploy provable, so it must not run on a
# logging fallback whose message shape and exit codes could differ from every other gate.
# shellcheck source=/dev/null
source scripts/__lib/common.sh

IMAGE_PREFIX="${CMS_SIGNED_IMAGE_PREFIX:-ghcr.io/champyod/cms-docker-}"
RECORD_PATH="config/generated/deploy-digests.log"

[[ $# -ge 1 ]] || log_die "reason=usage — scripts/__record_deploy_digest.sh <stack> <image-ref> [<image-ref>...]" 2
STACK="$1"
shift
[[ $# -ge 1 ]] || log_die "reason=no-images — no image refs were passed for ${STACK}, so the deploy has nothing it can name." 2

COMMIT="$(git rev-parse HEAD 2>/dev/null || true)"
[[ -n "$COMMIT" ]] || log_die "reason=no-commit — the checkout has no commit to name, so the deploy cannot be tied to a revision." 3
BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
TREE="clean"
[[ -z "$(git status --porcelain 2>/dev/null || true)" ]] || TREE="dirty"
RECORDED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

record="$(printf 'recorded_at=%s\nstack=%s\nmode=img\ncommit=%s\nbranch=%s\ntree=%s\n' \
  "${RECORDED_AT}" "${STACK}" "${COMMIT}" "${BRANCH:--}" "${TREE}")"

resolved=0
for image in "$@"; do
  [[ -n "$image" ]] || continue
  [[ "$image" == "$IMAGE_PREFIX"* ]] || continue
  digest="$(docker image inspect "$image" --format '{{index .RepoDigests 0}}' 2>/dev/null || true)"
  [[ -n "$digest" ]] \
    || log_die "reason=digest-unresolved — ${image} has no repository digest in the local image store, so what the host now runs cannot be proved. Nothing was recorded." 4
  record="${record}${image}=${digest}"$'\n'
  resolved=$((resolved + 1))
done
[[ "$resolved" -gt 0 ]] \
  || log_die "reason=no-own-images — none of the refs passed for ${STACK} is an image this repository builds, so there is nothing to record." 2

mkdir -p "$(dirname -- "${RECORD_PATH}")" 2>/dev/null \
  || log_die "reason=record-unwritable — cannot create $(dirname -- "${RECORD_PATH}"), so the deploy cannot be proved." 5
printf '%s\n' "${record}" >> "${RECORD_PATH}"

log_info "deploy digest record written: ${STACK} commit=${COMMIT} tree=${TREE} images=${resolved} -> ${RECORD_PATH}"
