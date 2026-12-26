#!/usr/bin/env bash
# The waiver table's CI entry: gate on it, render the suppressions it licenses.
#
# WHY a wrapper over the renderer: three CI jobs need the same two commands against the same
# committed export, and the export's path belongs in one place — a job that pointed at a different
# file would be reading a list nobody maintains. The renderer reads the committed file only; the
# export is rendered by the live admin API when the waiver table changes.
#
# WHY the export is a committed file and not a query: CI holds no credential that can read the
# panel or its database, by design (docs/SECURITY-FEED.md §"Suppressions in CI"). Rendering
# security/waivers.json needs the panel's DATABASE_URL and is an operator/panel-side command:
#
#   the live admin API renders security/waivers.json from the waiver table
#
# Usage:
#   __security_waivers.sh check                     # exit 1 when a waiver is past its review date
#   __security_waivers.sh render --trivy .trivyignore
#   __security_waivers.sh render --audit-ids "$RUNNER_TEMP/waiver-audit-ids"
set -eu
if (set -o pipefail 2>/dev/null); then
  set -o pipefail
fi
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
# shellcheck source=/dev/null
source "${SCRIPT_DIR}/__lib/common.sh"

WAIVER_EXPORT="security/waivers.json"
RENDERER="scripts/security-waivers.ts"

mode="${1:-}"
case "$mode" in
  check|render) ;;
  *)
    log_die "usage: $0 check|render [--trivy <path>] [--audit-ids <path>]" 2
    ;;
esac
shift

if ! bun_bin="$(resolve_bun)"; then
  log_die "bun is required to read the waiver export and is not installed" 1
fi
[ -f "${REPO_ROOT}/${WAIVER_EXPORT}" ] || log_die "missing ${WAIVER_EXPORT} — refresh the committed waiver export from the live waiver table" 1
[ -f "${REPO_ROOT}/${RENDERER}" ] || log_die "missing ${RENDERER}" 1

cd "$REPO_ROOT"
exec "$bun_bin" "$RENDERER" "$mode" --from "$WAIVER_EXPORT" "$@"
