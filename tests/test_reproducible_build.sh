#!/usr/bin/env bash
# tests/test_reproducible_build.sh — one commit builds one image, or the build fails.
#
# WHAT IT DECIDES (F-9001): the four deployable Dockerfiles this repository owns install only what
# they name, and a name the archive cannot serve aborts the build instead of resolving other bytes.
#   1. no build moves the base forward (no apt upgrade/dist-upgrade, no apk upgrade);
#   2. every apt and apk package names an exact version, and the install invocation propagates the
#      installer's own failure, so a pin the archive no longer serves fails the build;
#   3. pip runs with --require-hashes and every requirement carries the sha256 of what it publishes,
#      so an artifact swapped under the same version is refused.
# The packaging tools are stubbed for the driven probes, so the suite needs no network, no daemon
# and no privileges.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DOCKERFILES=("Dockerfile" "docker/monitor/Dockerfile" "docker/scheduler/Dockerfile" "docker/security-scan/Dockerfile")
CONSTRAINTS=("constraints.txt" "src/constraints.txt")

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/reproducible-build.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT
STUB_BIN="${WORK}/bin"
mkdir -p "${STUB_BIN}"
BRACE_OPEN='${'
BRACE_CLOSE='}'

apt_specs() { # <file>: package tokens this file asks apt to install, one per line
  awk '
    /^[[:space:]]*#/ { next }
    /PACKAGES=\(/ { inarr = 1; next }
    inarr && /^[[:space:]]*\)/ { inarr = 0; next }
    inarr {
      line = $0; sub(/#.*/, "", line)
      n = split(line, words, /[[:space:]]+/)
      for (i = 1; i <= n; i++) if (words[i] != "") print words[i]
      next
    }
    /PACKAGES\+=\(/ {
      line = $0; sub(/.*PACKAGES\+=\(/, "", line); sub(/\).*/, "", line)
      n = split(line, words, /[[:space:]]+/)
      for (i = 1; i <= n; i++) if (words[i] != "") print words[i]
      next
    }
    /apt-get[[:space:]]+install/ {
      line = $0; sub(/#.*/, "", line); sub(/.*apt-get[[:space:]]+install/, "", line)
      n = split(line, words, /[[:space:]]+/)
      for (i = 1; i <= n; i++) if (words[i] != "") print words[i]
    }
  ' "$1"
}

apk_specs() { # <file>: package tokens this file asks apk add, one per line
  awk '
    /apk[[:space:]]+add/ { inn = 1 }
    inn {
      line = $0
      sub(/.*apk[[:space:]]+add/, "", line)
      sub(/#.*/, "", line)
      gsub(/\\/, "", line)
      sub(/\|\|.*/, "", line)
      n = split(line, words, /[[:space:]]+/)
      for (i = 1; i <= n; i++) if (words[i] != "" && words[i] != "&&") print words[i]
      if ($0 !~ /\\$/) inn = 0
    }
  ' "$1"
}

spec_is_pinned() { # <spec>: name=version, the version starting with a digit (an epoch counts)
  [[ "$1" =~ ^[a-z0-9.+_-]+=[0-9] ]]
}

printf '\n== no build moves the base forward ==\n'
for f in "${DOCKERFILES[@]}"; do
  file="${REPO_ROOT}/${f}"
  hits="$(grep -nE '^[^#]*(apt-get|apt)[[:space:]]+(-[a-z]+[[:space:]]+|--[a-z-]+[[:space:]]+)*(dist-upgrade|upgrade)|^[^#]*apk[[:space:]]+upgrade' "${file}" 2>/dev/null || true)"
  if [[ -n "${hits}" ]]; then
    no "${f} does not move the base forward ($(head -1 <<<"${hits}"))"
  else
    ok "${f} does not move the base forward"
  fi
done

printf '\n== every apt and apk package names an exact version ==\n'
declare -A ARG_DEFAULT=()
for f in "${DOCKERFILES[@]}"; do
  file="${REPO_ROOT}/${f}"
  ARG_DEFAULT=()
  while IFS= read -r kv; do
    ARG_DEFAULT["${kv%%=*}"]="${kv#*=}"
  done < <(grep -E '^ARG[[:space:]]+[A-Z_][A-Z0-9_]*=' "${file}" | sed -E 's/^ARG[[:space:]]*//')
  case "${f}" in
    docker/monitor/Dockerfile | docker/security-scan/Dockerfile) tool="apk" ;;
    *) tool="apt" ;;
  esac
  if [[ "${tool}" == "apk" ]]; then mapfile -t tokens < <(apk_specs "${file}"); else mapfile -t tokens < <(apt_specs "${file}"); fi
  for spec in "${tokens[@]}"; do
    spec="${spec//\"/}"
    case "${spec}" in
      '' | '-'* | '&&' | '\' | *'${PACKAGES[@]}'*) continue ;;
    esac
    if [[ "${spec}" == *'${'* ]]; then
      arg="${spec#*=}"
      arg="${arg#${BRACE_OPEN}}"; arg="${arg%${BRACE_CLOSE}}"
      default="${ARG_DEFAULT[${arg}]:-}"
      pattern="${BRACE_OPEN}${arg}}"
      spec="${spec//$pattern/$default}"
      if [[ -z "${default}" ]]; then
        no "${f} resolves ${arg} to a version"
        continue
      fi
    fi
    if spec_is_pinned "${spec}"; then
      ok "${f} pins ${spec}"
    else
      no "${f} leaves a package unversioned: ${spec}"
    fi
  done
done

printf '\n== a pin the archive cannot serve fails the install ==\n'
cat > "${STUB_BIN}/apt-get" <<'STUB'
#!/usr/bin/env bash
[[ "${1:-}" == "install" ]] || exit 0
shift
rc=0
for arg in "${@}"; do
  [[ "${arg}" == -* ]] && continue
  arg="${arg//\"/}"
  if [[ "${arg}" != *=* ]]; then echo "E: ${arg} has no version pin" >&2; rc=100; continue; fi
  name="${arg%%=*}"; version="${arg#*=}"
  grep -qxF "${name} ${version}" "${APT_STUB_SERVED:?}" || { echo "E: Version '${version}' for '${name}' was not found" >&2; rc=100; }
done
exit "${rc}"
STUB
cat > "${STUB_BIN}/apk" <<'STUB'
#!/usr/bin/env bash
[[ "${1:-}" == "add" ]] || exit 0
shift
rc=0
for arg in "${@}"; do
  [[ "${arg}" == -* ]] && continue
  if [[ "${arg}" != *=* ]]; then echo "ERROR: ${arg}: no version pin" >&2; rc=1; continue; fi
  name="${arg%%=*}"; version="${arg#*=}"
  grep -qxF "${name} ${version}" "${APK_STUB_SERVED:?}" || { echo "ERROR: ${name}-${version}: no such package" >&2; rc=1; }
done
exit "${rc}"
STUB
chmod +x "${STUB_BIN}/apt-get" "${STUB_BIN}/apk"
for f in "${DOCKERFILES[@]}"; do
  file="${REPO_ROOT}/${f}"
  case "${f}" in
    docker/monitor/Dockerfile | docker/security-scan/Dockerfile) tool="apk" ;;
    *) tool="apt" ;;
  esac
  if [[ "${tool}" == "apk" ]]; then mapfile -t tokens < <(apk_specs "${file}"); else mapfile -t tokens < <(apt_specs "${file}"); fi
  declare -A LOCAL_ARG=()
  while IFS= read -r kv; do LOCAL_ARG["${kv%%=*}"]="${kv#*=}"; done < <(grep -E '^ARG[[:space:]]+[A-Z_][A-Z0-9_]*=' "${file}" | sed -E 's/^ARG[[:space:]]*//')
  specs=""
  : > "${WORK}/served"
  for spec in "${tokens[@]}"; do
    spec="${spec//\"/}"
    case "${spec}" in
      '' | '-'* | '&&' | '\' | *'${PACKAGES[@]}'*) continue ;;
    esac
    if [[ "${spec}" == *'${'* ]]; then
      arg="${spec#*=}"
      arg="${arg#${BRACE_OPEN}}"; arg="${arg%${BRACE_CLOSE}}"
      pattern="${BRACE_OPEN}${arg}}"
      spec="${spec//$pattern/${LOCAL_ARG[${arg}]}}"
    fi
    specs="${specs} ${spec}"
    printf '%s\n' "${spec%%=*} ${spec#*=}" >> "${WORK}/served"
  done
  : > "${WORK}/unserved"
  if [[ "${tool}" == "apk" ]]; then
    probe="apk add --no-cache ${specs}"
    served_var="APK_STUB_SERVED"
  else
    probe="apt-get install -y ${specs}"
    served_var="APT_STUB_SERVED"
  fi
  if ( PATH="${STUB_BIN}:${PATH}" env "${served_var}=${WORK}/served" bash -c "${probe}" >/dev/null 2>&1 ); then
    ok "${f}: the pinned install succeeds when every pin is served"
  else
    no "${f}: the pinned install succeeds when every pin is served"
  fi
  if ( PATH="${STUB_BIN}:${PATH}" env "${served_var}=${WORK}/unserved" bash -c "${probe}" >/dev/null 2>&1 ); then
    no "${f}: a pin the archive cannot serve fails the install"
  else
    ok "${f}: a pin the archive cannot serve fails the install"
  fi
done
for f in "${DOCKERFILES[@]}"; do
  file="${REPO_ROOT}/${f}"
  hits="$(grep -nE '^[^#]*\|\|[[:space:]]*(true|:|exit[[:space:]]+0)|^[^#]*;[[:space:]]*(true|:)|^[^#]*set[[:space:]]+\+e' "${file}" 2>/dev/null || true)"
  if [[ -n "${hits}" ]]; then
    no "${f} does not swallow an install failure ($(head -1 <<<"${hits}"))"
  else
    ok "${f} does not swallow an install failure"
  fi
done
if grep -qF '#!/bin/bash -ex' "${REPO_ROOT}/Dockerfile"; then
  ok "the core install script runs under bash -e (a failed install aborts the layer)"
else
  no "the core install script runs under bash -e (a failed install aborts the layer)"
fi

printf '\n== pip runs with --require-hashes over a fully hashed set ==\n'
for c in "${CONSTRAINTS[@]}"; do
  file="${REPO_ROOT}/${c}"
  flags="$(grep -c '^--require-hashes$' "${file}" || true)"
  reqs=0
  hashed=0
  missing=""
  while IFS= read -r line; do
    reqs=$((reqs + 1))
    if grep -qE -- '--hash=sha256:[0-9a-f]{64}' <<<"${line}"; then
      hashed=$((hashed + 1))
    else
      missing="${missing} ${line%%==*}"
    fi
  done < <(grep -E '^[A-Za-z0-9_.-]+==' "${file}")
  if [[ "${flags}" -eq 1 ]]; then
    ok "${c} declares --require-hashes"
  else
    no "${c} declares --require-hashes (found ${flags})"
  fi
  if [[ "${reqs}" -gt 0 && "${hashed}" -eq "${reqs}" ]]; then
    ok "${c}: every requirement carries a sha256 (${hashed}/${reqs})"
  else
    no "${c}: every requirement carries a sha256 (${hashed}/${reqs}, missing:${missing:- none})"
  fi
  malformed="$(grep -oE -- '--hash=sha256:[^ ]+' "${file}" | sed -e 's/.*sha256://' | awk 'length($0) != 64 || $0 ~ /[^0-9a-f]/' | head -3)"
  if [[ -z "${malformed}" ]]; then
    ok "${c}: every sha256 is 64 lowercase hex characters"
  else
    no "${c}: every sha256 is 64 lowercase hex characters (got: ${malformed})"
  fi
done
if grep -qF "'install', '-r', 'constraints.txt'" "${REPO_ROOT}/src/install.py"; then
  ok "the pip install path reads the hashed requirements file"
else
  no "the pip install path reads the hashed requirements file"
fi
if grep -qF 'cat constraints.txt src/constraints.txt' "${REPO_ROOT}/Dockerfile"; then
  ok "the image installs the merged requirement set, not one file of it"
else
  no "the image installs the merged requirement set, not one file of it"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "${pass}" "${fail}"
if [[ "${fail}" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
