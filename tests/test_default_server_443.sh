#!/usr/bin/env bash
# tests/test_default_server_443.sh — one 443 server answers names no vhost owns.
#
# WHY (F-S02-01): none of the 443 blocks declared default_server, so nginx served the first block —
# the contest application — to any Host its server_name set did not match, complete with the app body
# and its Set-Cookie. The certificate SAN narrows who gets that far, but that is a client-side
# mitigation, not the control.
#
# WHAT THIS SUITE DECIDES: every subset of the four configured domains the renderer can emit renders
# exactly one 443 default_server; that block answers a refusal (nginx's own 404 — no application body,
# no Set-Cookie); and every configured name keeps its own vhost. It drives the real renderer inside
# the shared domain sandbox. No network, no container, no certificate.
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DOMAIN="${REPO_ROOT}/scripts/__domain.sh"
TEMPLATE="${REPO_ROOT}/config/grader.nginx.conf.template"

# shellcheck source=__lib/domain_sandbox.sh
source "${SCRIPT_DIR}/__lib/domain_sandbox.sh"
trap domain_sandbox_cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }

sandbox() {
  local dir
  dir="$(domain_sandbox)"
  cp "${TEMPLATE}" "${dir}/config/"
  printf '#!/bin/bash\nexit 0\n' > "${dir}/bin/certbot"
  printf '#!/bin/bash\nexit 0\n' > "${dir}/bin/docker"
  chmod +x "${dir}/bin"/*
  printf '%s' "${dir}"
}

render() { # <dir> [domain flags...]; renders into <dir>/config/grader.nginx.conf
  local dir="$1"
  shift
  env -i PATH="${dir}/bin:${PATH}" HOME="${HOME}" bash "${dir}/scripts/__domain.sh" setup --apply \
    --cert selfsigned --email ops@example.org "${@}" >/dev/null 2>&1
}

flag_for() {
  case "$1" in
    primary) printf -- '--domain' ;;
    admin) printf -- '--admin-domain' ;;
    ranking) printf -- '--ranking-domain' ;;
    oj) printf -- '--oj-domain' ;;
  esac
}

name_for() {
  printf '%s.example.org' "$1"
}

# Renders the subset a bitmask names (bit 0 primary, 1 admin, 2 ranking, 3 OJ). Prints the directory.
render_subset() {
  local mask="$1" dir bit=0 label flags=()
  dir="$(sandbox)"
  for label in primary admin ranking oj; do
    if (( mask & (1 << bit) )); then
      flags+=("$(flag_for "$label")" "$(name_for "$label")")
    fi
    bit=$((bit + 1))
  done
  render "$dir" "${flags[@]}"
  printf '%s' "$dir"
}

labels_for() { # <mask>: a readable list of the configured names in the subset
  local mask="$1" bit=0 label out=""
  for label in primary admin ranking oj; do
    if (( mask & (1 << bit) )); then
      out="${out} ${label}"
    fi
    bit=$((bit + 1))
  done
  printf '%s' "${out# }"
}

# The server block that carries default_server, from its opening brace to its matching close.
default_block() { # <conf>
  awk '
    /listen 443 ssl .*default_server/ { hit = NR }
    { lines[NR] = $0 }
    END {
      start = 0
      for (i = hit; i >= 1; i--) if (lines[i] ~ /^server \{/) { start = i; break }
      for (j = start; j <= NR; j++) { print lines[j]; if (lines[j] ~ /^}/) exit }
    }
  ' "$1"
}

printf '\n== the defect: no 443 default_server at the base ==\n'
# The template itself must ask for the block; a renderer that forgot it would leave the first vhost
# in front of unmapped names again.
if grep -qF '${TLS_DEFAULT_SERVER}' "$TEMPLATE"; then
  ok "the template asks the renderer for the 443 default server"
else
  no "the template does not ask for the 443 default server"
fi
if grep -qE 'listen 443 ssl.*default_server' "$TEMPLATE"; then
  no "the template hard-codes default_server instead of letting the renderer decide"
else
  ok "no template block claims default_server on 443 (the renderer decides)"
fi

printf '\n== every configured-domain subset renders exactly one 443 default_server ==\n'
for mask in $(seq 1 15); do
  subset="$(labels_for "$mask")"
  dir="$(render_subset "$mask")"
  conf="${dir}/config/grader.nginx.conf"
  if [[ ! -f "${conf}" ]]; then
    no "the subset ${subset} renders a front config"
    continue
  fi
  default_count="$(grep -cE '^[[:space:]]*listen 443 ssl.*default_server' "${conf}" 2>/dev/null || true)"
  if [[ "${default_count}" -eq 1 ]]; then
    ok "subset ${subset}: exactly one 443 default_server"
  else
    no "subset ${subset}: ${default_count} 443 default_server declaration(s), not one"
  fi
  names_in_subset="$(printf '%s\n' "${subset}" | tr ' ' '\n' | grep -c . || true)"
  listen_count="$(grep -cE '^[[:space:]]*listen 443 ssl' "${conf}" 2>/dev/null || true)"
  if [[ "${listen_count}" -eq "$((names_in_subset + 1))" ]]; then
    ok "subset ${subset}: ${listen_count} 443 servers = ${names_in_subset} names + the default"
  else
    no "subset ${subset}: ${listen_count} 443 servers, expected $((names_in_subset + 1))"
  fi
  block="${dir}/default.txt"
  default_block "${conf}" > "${block}"
  # The default block serves the same certificate the vhosts do: one lineage for the deployment.
  cert_path="$(sed -nE 's/^[[:space:]]*ssl_certificate[[:space:]]+(.*);/\1/p' "${block}" | head -1)"
  cert_uses="${cert_path:+$(grep -cF -- "${cert_path}" "${conf}" 2>/dev/null || true)}"
  if [[ -s "${block}" ]] &&
     grep -qF 'server_name _;' "${block}" &&
     grep -qF 'return 404;' "${block}" &&
     [[ -n "${cert_path}" && "${cert_uses:-0}" -eq "$((names_in_subset + 1))" ]] &&
     ! grep -qE 'proxy_pass|Set-Cookie|add_header|location|root |alias |try_files' "${block}"; then
    ok "subset ${subset}: the default block refuses with nginx's own 404 and no application body"
  else
    no "subset ${subset}: the default block is not a bodyless refusal"
  fi
  configured_ok=1
  for label in primary admin ranking oj; do
    if printf '%s\n' "${subset}" | tr ' ' '\n' | grep -qxF "${label}"; then
      grep -qF "server_name ${label}.example.org;" "${conf}" || configured_ok=0
    fi
  done
  if [[ "${configured_ok}" -eq 1 ]]; then
    ok "subset ${subset}: every configured name keeps its own 443 vhost"
  else
    no "subset ${subset}: a configured name lost its own 443 vhost"
  fi
done

printf '\n== the renderer refuses a front without exactly one 443 default server ==\n'
dir="$(sandbox)"
# The template is mutated, not the renderer: a render that would drop the block must fail closed
# instead of loading a front where the first vhost answers unmapped names.
sed -i '/^\${TLS_DEFAULT_SERVER}$/d' "${dir}/config/grader.nginx.conf.template"
log="${dir}/render.log"
env -i PATH="${dir}/bin:${PATH}" HOME="${HOME}" bash "${dir}/scripts/__domain.sh" setup --apply \
  --cert selfsigned --email ops@example.org --domain grader.example.org > "${log}" 2>&1 || true
if grep -qF 'reason=default-server-count' "${log}" 2>/dev/null; then
  ok "a render without the default server is refused, naming the count"
else
  no "a render without the default server was not refused with a named reason"
fi
if [[ ! -f "${dir}/config/grader.nginx.conf" ]]; then
  ok "the refused render left no front config behind for the container to mount"
else
  no "the refused render left a front config behind"
fi

printf '\nPASS: %d  FAIL: %d\n' "${pass}" "${fail}"
[[ "${fail}" -eq 0 ]]
