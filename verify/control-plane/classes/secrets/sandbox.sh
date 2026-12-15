#!/usr/bin/env bash
# The `secrets` class's sandbox tree: a throwaway copy of the two scripts the audit reads
# (`__secrets-rotate.sh` and `__ranking_credentials.sh`) plus the lib, and only the config files the
# scenario names, so a row's answer cannot depend on whether this checkout carries a `.env`.
#
# Usage: sandbox.sh <scenario>, one of no-env, weak, clean. Prints, one `NAME=value` per line, the
# variables the scenario runs with; the tree path is on the line `TREE=<path>`.
#
# `no-env` has no `.env` at all; `weak` fills every audited file with a default or placeholder and
# a remote `WORKER_0`; `clean` fills every one with a strong value and a loopback `WORKER_0`.

set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "secrets sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib" "$tree/config" "$tree/admin-panel"
  cp "$ROOT/scripts/__secrets-rotate.sh" "$ROOT/scripts/__ranking_credentials.sh" "$tree/scripts/"
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
}

# A 64-hex value that no weak rule matches; the audits only compare it against their default list.
strong() {
  printf '9f2c7a1b4e6d8f0a3c5e7b9d1f2a4c6e8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a'
}

write_weak() {
  printf 'POSTGRES_PASSWORD=cmspassword\nAUTH_SECRET=CHANGE_ME_auth\nWORKER_0=10.0.0.5:26000\n' >"$tree/.env"
  printf 'AUTH_SECRET=admin\nSECRET_KEY=admin\n' >"$tree/admin-panel/.env"
  printf '[core]\nCMS_SECRET_KEY = DEFAULT_SECRET_KEY\n' >"$tree/config/cms.toml"
  printf 'admin:admin\n' >"$tree/config/funnel.htpasswd"
  printf 'admin:admin\n' >"$tree/config/htpasswd_rws"
  printf 'username = ""\npassword = ""\n' >"$tree/config/cms.ranking.sample.toml"
  printf 'username = "grader"\npassword = "short"\n' >"$tree/config/cms.ranking.toml"
}

write_clean() {
  local value
  value="$(strong)"
  printf 'POSTGRES_PASSWORD=%s\nAUTH_SECRET=%s\nWORKER_0=127.0.0.1:26000\n' "$value" "$value" >"$tree/.env"
  printf 'AUTH_SECRET=%s\nSECRET_KEY=%s\n' "$value" "$value" >"$tree/admin-panel/.env"
  printf '[core]\nCMS_SECRET_KEY = "%s"\n' "$value" >"$tree/config/cms.toml"
  # A digest line that is not `admin:admin`; the audit only asks whether that pair is still admitted.
  printf 'admin:%s\n' 'notdefault' >"$tree/config/funnel.htpasswd"
  printf 'admin:%s\n' 'notdefault' >"$tree/config/htpasswd_rws"
  printf 'username = ""\npassword = ""\n' >"$tree/config/cms.ranking.sample.toml"
  printf 'username = "grader"\npassword = "Rt7-areYouSerious-2026"\n' >"$tree/config/cms.ranking.toml"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  case "$scenario" in
    no-env) ;;
    weak) write_weak ;;
    clean) write_clean ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  printf 'TREE=%s\n' "$tree"
}

main "$@"
