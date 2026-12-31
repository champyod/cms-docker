#!/usr/bin/env bash
# tests/test_container_logging.sh — every container is bounded, the funnel has its auth file, and
# the privileged / socket exceptions are exactly the ones named.
#
# The defects (F-305, F-306, F-307): no service declared a `logging:` cap, so one chatty container
# filled the host disk; `config/funnel.htpasswd` was mounted but never created, and docker turns a
# missing bind source into a directory, which nginx then refuses to start on; and the read-write
# docker socket was mounted without a word about why.
#
# Asserted on the rendered compose project, not on the source text: the anchors a compose file uses
# are invisible until they are merged, so a service that silently inherits no logging stanza would
# pass a grep and fail here.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
MAKEFILE="${REPO_ROOT}/Makefile"

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/container-logging.XXXXXX")"
trap 'rm -rf "${WORK}"' EXIT

# The service sets this suite holds the deploy to. Named rather than inferred: a new read-write
# socket mount, or a second privileged service, has to be argued for here.
EXPECTED_RW_SOCKET="admin-panel-next admin-panel-next-b exposure-reconciler scheduler"
EXPECTED_PRIVILEGED="worker"

# One rendered project per compose file, so the overlay-only files (security, waf, domain, ...) are
# merged the way they are deployed rather than read as standalone fragments.
render_project() { # <file> [<extra -f files>...]; prints the YAML, nothing else
  local base="$1"; shift
  local -a files=(-f docker-compose.yml)
  case "$base" in
    docker-compose.yml) ;;
    docker-compose.waf.yml) files+=(-f docker-compose.domain.yml) ;;
  esac
  [[ "$base" == "docker-compose.yml" ]] || files+=(-f "$base")
  ( cd "${REPO_ROOT}" && docker compose "${files[@]}" --profile "*" config 2>/dev/null )
}

printf '\n== every service carries a log cap ==\n'
for compose_file in docker-compose.yml docker-compose.domain.yml docker-compose.edge.yml docker-compose.monitoring.yml \
                    docker-compose.security.yml docker-compose.socket-proxy.yml \
                    docker-compose.tailscale.yml docker-compose.vault.yml docker-compose.waf.yml; do
  rendered="$(render_project "${compose_file}")"
  if [[ -z "${rendered}" ]]; then
    no "${compose_file} renders a compose project"
    continue
  fi
  printf '%s' "${rendered}" > "${WORK}/rendered.yml"
  verdict="$(python3 - "${WORK}/rendered.yml" <<'PY'
import sys, yaml
project = yaml.safe_load(open(sys.argv[1])) or {}
services = project.get("services") or {}
missing = []
uncapped = []
for name, svc in services.items():
    logging = (svc or {}).get("logging") or {}
    options = logging.get("options") or {}
    if not logging:
        missing.append(name)
    elif not (options.get("max-size") and options.get("max-file")):
        uncapped.append(name)
print("%d|%s|%s" % (len(services), ",".join(sorted(missing)), ",".join(sorted(uncapped))))
PY
)"
  count="${verdict%%|*}"; rest="${verdict#*|}"; missing="${rest%%|*}"; uncapped="${rest#*|}"
  if [[ "${count}" -eq 0 ]]; then
    no "${compose_file} renders at least one service"
  elif [[ -n "${missing}" ]]; then
    no "${compose_file}: every service declares logging (missing: ${missing})"
  elif [[ -n "${uncapped}" ]]; then
    no "${compose_file}: every logging stanza caps size and count (uncapped: ${uncapped})"
  else
    ok "${compose_file}: all ${count} services carry a size and count cap"
  fi
done

printf '\n== the cap is one definition per file, and it is overridable ==\n'
for compose_file in docker-compose*.yml; do
  anchors="$(grep -cE '^x-logging: &cms-logging$' "${REPO_ROOT}/${compose_file}" || true)"
  refs="$(grep -cE '^    logging: \*cms-logging$' "${REPO_ROOT}/${compose_file}" || true)"
  services="$(awk '/^services:/{f=1;next} f&&/^[a-zA-Z_]/{exit} f&&/^  [a-zA-Z0-9_-]+:$/{n++} END{print n+0}' "${REPO_ROOT}/${compose_file}")"
  if [[ "${anchors}" -eq 1 && "${refs}" -eq "${services}" ]]; then
    ok "${compose_file}: one anchor, referenced by all ${services} services"
  else
    no "${compose_file}: one anchor referenced by every service (anchors=${anchors} refs=${refs} services=${services})"
  fi
done
# The anchors live in eight files because a YAML anchor cannot cross one, so the suite is what keeps
# them one value: a changed cap in any file is a deploy where two containers are bounded differently.
CAPS="$(grep -h -A 4 '^x-logging: &cms-logging$' "${REPO_ROOT}"/docker-compose*.yml | grep -E 'max-(size|file):' | sort -u)"
if [[ "$(wc -l <<<"${CAPS}" | tr -d ' ')" -eq 2 ]]; then
  ok "every file bounds its containers the same way ($(tr '\n' ' ' <<<"${CAPS}"))"
else
  no "every file bounds its containers the same way (distinct settings: $(tr '\n' ' ' <<<"${CAPS}"))"
fi

printf '\n== the funnel auth file exists before the container mounts it ==\n'
if grep -qF './config/funnel.htpasswd:/etc/nginx/funnel.htpasswd:ro' "${REPO_ROOT}/docker-compose.yml"; then
  ok "the proxy mounts the funnel auth file"
else
  no "the proxy mounts the funnel auth file"
fi
if grep -qxF 'config/funnel.htpasswd' "${REPO_ROOT}/.gitignore"; then
  ok "the auth file is generated outside git"
else
  no "the auth file is generated outside git"
fi
if git -C "${REPO_ROOT}" ls-files --error-unmatch config/funnel.htpasswd >/dev/null 2>&1; then
  no "the auth file is not tracked"
else
  ok "the auth file is not tracked"
fi
# The proxy starts through `contest`, which brings up the bind override through `expose`, so the
# auth file has to be built there — before any container that mounts it.
if [[ -n "$(awk '/^expose:$/{f=1;next} f&&/^[^\t]/{exit} f&&/funnel-auth/{print}' "${MAKEFILE}")" ]] \
  && grep -qE '^contest: .*expose' "${MAKEFILE}"; then
  ok "the target that starts the proxy builds the auth file first"
else
  no "the target that starts the proxy builds the auth file first"
fi

HTPASSWD="${REPO_ROOT}/config/funnel.htpasswd"
saved=""
if [[ -f "${HTPASSWD}" ]]; then
  saved="${WORK}/funnel.htpasswd.saved"
  cp -p "${HTPASSWD}" "${saved}"
fi
rm -f "${HTPASSWD}"
if ( cd "${REPO_ROOT}" && make -s funnel-auth > "${WORK}/funnel-auth.log" 2>&1 ); then
  if [[ -s "${HTPASSWD}" ]]; then
    ok "make funnel-auth creates the missing auth file"
  else
    no "make funnel-auth creates the missing auth file"
  fi
  if [[ "$(stat -c '%a' "${HTPASSWD}" 2>/dev/null || stat -f '%Lp' "${HTPASSWD}")" == "600" ]]; then
    ok "the generated auth file is 0600"
  else
    no "the generated auth file is 0600"
  fi
  if grep -qE '^[a-zA-Z0-9_.]+:\$apr1\$' "${HTPASSWD}"; then
    ok "the generated file is a usable htpasswd entry"
  else
    no "the generated file is a usable htpasswd entry"
  fi
  if grep -qF 'printed once' "${WORK}/funnel-auth.log"; then
    ok "the generated password is shown once, not silently invented"
  else
    no "the generated password is shown once, not silently invented"
  fi
else
  no "make funnel-auth succeeds (see ${WORK}/funnel-auth.log)"
fi
# Leave the tree as it was found: the file is a deploy artifact, not a fixture.
if [[ -n "${saved}" ]]; then cp -p "${saved}" "${HTPASSWD}"; else rm -f "${HTPASSWD}"; fi

printf '\n== the privileged and socket exceptions are exactly the named ones ==\n'
RENDERED_BASE="$(render_project docker-compose.yml)"
printf '%s' "${RENDERED_BASE}" > "${WORK}/base.yml"
FACTS="$(python3 - "${WORK}/base.yml" <<'PY'
import sys, yaml
services = (yaml.safe_load(open(sys.argv[1])) or {}).get("services") or {}
rw, ro, priv = [], [], []
for name, svc in services.items():
    for vol in (svc or {}).get("volumes") or []:
        if isinstance(vol, dict):
            source, read_only = vol.get("source"), bool(vol.get("read_only"))
        else:
            parts = str(vol).split(":")
            source, read_only = parts[0], len(parts) > 2 and parts[2] == "ro"
        if source == "/var/run/docker.sock":
            (ro if read_only else rw).append(name)
    if (svc or {}).get("privileged"):
        priv.append(name)
print("%s|%s|%s" % (" ".join(sorted(rw)), " ".join(sorted(ro)), " ".join(sorted(priv))))
PY
)"
RW_SET="${FACTS%%|*}"; REST="${FACTS#*|}"; RO_SET="${REST%%|*}"; PRIV_SET="${REST#*|}"
if [[ "${RW_SET}" == "${EXPECTED_RW_SOCKET}" ]]; then
  ok "the read-write socket mounts are exactly the named residual (${RW_SET})"
else
  no "the read-write socket mounts are exactly the named residual (got: ${RW_SET}; expected: ${EXPECTED_RW_SOCKET})"
fi
if [[ -n "${RO_SET}" ]] && ! grep -qw "$(cut -d' ' -f1 <<<"${RO_SET}")" <<<"${RW_SET}"; then
  ok "the read-only consumers stay read-only (${RO_SET})"
else
  no "the read-only consumers stay read-only (${RO_SET})"
fi
if [[ "${PRIV_SET}" == "${EXPECTED_PRIVILEGED}" ]]; then
  ok "the one privileged service is the named exception (${PRIV_SET})"
else
  no "the one privileged service is the named exception (got: ${PRIV_SET})"
fi
# A mount or a flag with no reason beside it is the defect F-305 recorded, so every one of them
# has to carry a WHY or an ACCEPTED RESIDUAL line above it in the file that declares it.
undocumented="$(awk '
  FNR == 1 { delete lines }
  { lines[FNR] = $0 }
  /docker\.sock:\/var\/run\/docker\.sock[[:space:]]*$/ || /privileged:[[:space:]]*true/ {
    reason = 0
    for (i = FNR - 12; i < FNR; i++) if (i > 0 && lines[i] ~ /#[^\n]*(WHY|RESIDUAL)/) reason = 1
    if (!reason) printf "%s:%d ", FILENAME, FNR
  }
' "${REPO_ROOT}"/docker-compose*.yml)"
if [[ -z "${undocumented}" ]]; then
  ok "every socket mount and privileged flag carries its reason"
else
  no "every socket mount and privileged flag carries its reason (undocumented: ${undocumented})"
fi
if grep -qF '/var/run/docker.sock:/var/run/docker.sock:ro' "${REPO_ROOT}/docker-compose.socket-proxy.yml"; then
  ok "the documented socket-proxy reads the socket read-only"
else
  no "the documented socket-proxy reads the socket read-only"
fi

printf '\n== summary ==\n'
printf 'PASS: %d  FAIL: %d\n' "$pass" "$fail"
if [[ "$fail" -ne 0 ]]; then exit 1; fi
printf 'ALL PASS\n'
