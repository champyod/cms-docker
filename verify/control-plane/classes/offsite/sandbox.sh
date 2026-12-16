#!/usr/bin/env bash
# The `offsite` class's sandbox tree: a throwaway copy of `scripts/__offsite-sync.sh` and its `__lib`
# while the script exists (the reference the captures are taken from), a `backups/` tree with real
# small gzip archives and an audit dump, and stub `gpg`/`rsync`/`ssh` on PATH so no row can reach a
# real keyring, a real tailnet node or the checkout's own backups.
#
# Usage: sandbox.sh <scenario>. Prints one `NAME=value` per line; the tree path is on `TREE=<path>`,
# and `STUB_ENV` carries the scenario's `.env` overrides (`OFFSITE_*` as `NAME=value`, space-joined)
# for both sides of a row; `STUB_LOG=/dev/null` keeps the gpg `--dump-options` probe out of `order`.
#
# Scenarios: `default`, `no-node`, `no-remote-path`, `no-backup-dir`, `no-archives`, `audit-ok`,
# `no-key`, `plaintext`, `plaintext-true`, `plaintext-banana`, `key-and-override`, `no-gpg`,
# `no-symkey-cache`, `rsync-fail`, `ssh-fail`, `encrypt-fail`, `dry-run`, `dry-run-plaintext`.
set -euo pipefail
LC_ALL=C
export LC_ALL

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly HERE
readonly ROOT="$HERE/../../../.."

fail() {
  echo "offsite sandbox: $1" >&2
  exit 2
}

tree=""
stub_env=""
path_override=""

stub() {
  mkdir -p "$(dirname "$1")"
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

# The fixtures every scenario shares: one small gzip archive (`cmsdb-…tar.gz`) with the real gzip
# magic, plus a `db/audit-log-….dump` only when the scenario asks for one.
make_fixtures() {
  mkdir -p "$tree/backups/db" "$tree/bin" "$tree/tmp"
  printf 'database dump for the offsite run\n' >"$tree/backups/seed.dump"
  tar czf "$tree/backups/cmsdb-20260101-000000.tar.gz" -C "$tree/backups" seed.dump
  rm -f "$tree/backups/seed.dump"
  printf 'audit log lines\n' >"$tree/backups/db/audit-log-20260101-000000.dump"
}

# The `.env` per scenario; the base values come from the scenario itself so a row states its config
# where the stub_env line does (an empty value is how a run loses a setting, never an inherited one).
write_env() {
  local node="$1" remote="$2" key="$3" allow="$4"
  : >"$tree/.env"
  {
    printf 'OFFSITE_TAILNET_NODE=%s\n' "$node"
    printf 'OFFSITE_REMOTE_PATH=%s\n' "$remote"
    printf 'OFFSITE_ENCRYPT_KEY=%s\n' "$key"
    [[ -z "$allow" ]] || printf 'OFFSITE_ALLOW_PLAINTEXT=%s\n' "$allow"
  } >>"$tree/.env"
}

# The stub gpg: records argv (not the key: the key is read from fd 3, the way the script hands it
# over), answers --dump-options from STUB_GPG_NO_SYMCACHE, --list-packets from STUB_GPG_BAD_PACKETS
# and every other call as a copier that names the key it was fed from fd 3 in the recorded file.
install_gpg_stub() {
  stub "$tree/bin/gpg" <<'STUB'
log="${STUB_LOG:-/dev/null}"
if [[ "${1:-}" == "--dump-options" ]]; then
  [[ "${STUB_GPG_NO_SYMCACHE:-1}" == 1 ]] && echo "--no-symkey-cache"
  exit 0
fi
printf 'gpg %s\n' "$*" >>"$log"
key=""
while IFS= read -r k || [[ -n "$k" ]]; do key="$k"; done <&3
case " $* " in
  *" --list-packets "*)
    if [[ "${STUB_GPG_BAD_PACKETS:-0}" == 1 ]]; then
      echo "stub: this file carries no packets"
    else
      printf ':symkey enc packet: version 4\n:encrypted data packet:\n'
    fi
    exit 0
    ;;
  *" --decrypt "*)
    args=("$@"); last=""
    for ((i = 0; i < ${#args[@]}; i++)); do
      [[ "${args[i]}" == "--" ]] && last="${args[i+1]}"
    done
    [[ -f "$last" ]] || exit 2
    cut -c17- -- "$last" | xargs -I{} cat -- {}
    exit 0
    ;;
  *" --output "*)
    if [[ "${STUB_GPG_FAIL:-0}" == 1 ]]; then
      exit 2
    fi
    args=("$@"); out=""; src=""
    for ((i = 0; i < ${#args[@]}; i++)); do
      [[ "${args[i]}" == "--output" ]] && out="${args[i+1]}"
      [[ "${args[i]}" == "--" ]] && src="${args[i+1]}"
    done
    # STUB-CIPHERTEXT: the first two bytes are neither gzip's 1f 8b nor text, then the source path
    # so the --decrypt arm reads the archive back.
    printf 'STUB-CIPHERTEXT %s' "$src" >"$out"
    exit 0
    ;;
esac
exit 0
STUB
}

install_stubs() {
  install_gpg_stub
  stub "$tree/bin/rsync" <<'STUB'
printf 'rsync %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
exit "${STUB_RSYNC_STATUS:-0}"
STUB
  stub "$tree/bin/ssh" <<'STUB'
printf 'ssh %s\n' "$*" >>"${STUB_LOG:-/dev/null}"
exit "${STUB_SSH_STATUS:-0}"
STUB
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_ENV=%s\n' "$stub_env"
  [[ -z "$path_override" ]] || printf 'CMS_SANDBOX_PATH=%s\n' "$path_override"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts/__lib"
  if [[ -f "$ROOT/scripts/__offsite-sync.sh" ]]; then cp "$ROOT/scripts/__offsite-sync.sh" "$tree/scripts/"; fi
  cp "$ROOT/scripts/__lib/common.sh" "$tree/scripts/__lib/"
  make_fixtures
  install_stubs
  local node="offsite-node.invalid" remote="/srv/offsite-suite" key="suite-passphrase-MARKER-4f1c9a" allow=""
  case "$scenario" in
    default) ;;
    no-node) node="" ;;
    no-remote-path) remote="" ;;
    no-backup-dir) stub_env="BACKUP_DIR=$tree/missing" ;;
    no-archives) rm -f "$tree/backups/"*.tar.gz ;;
    audit-ok) ;;
    no-key) key="" ;;
    plaintext) key="" allow="1" ;;
    plaintext-true) key="" allow="true" ;;
    plaintext-banana) key="" allow="banana" ;;
    key-and-override) allow="1" ;;
    no-gpg)
      # A PATH with the tree's stubs minus gpg: no gpg anywhere on it, so the encryption guard's
      # `command -v gpg` probe fails. The chain is `bin` (stubs, `bash` wrapper) → `mingpg/bin`
      # (coreutils, no gpg); the wrapper breaks the loop before it runs the real bash.
      mkdir -p "$tree/mingpg/bin"
      rm -f "$tree/bin/gpg"
      local tool resolved real_bash
      for tool in basename cat cut date dirname head ls mkdir od rm sha256sum stat tr awk xargs; do
        resolved="$(command -v "$tool" 2>/dev/null || true)"
        [[ -z "$resolved" ]] || ln -sf -- "$resolved" "$tree/mingpg/bin/$tool"
      done
      real_bash="$(command -v bash)"
      printf '#!/usr/bin/env bash\nPATH="%s" exec %s "$@"\n' "$tree/mingpg/bin" "$real_bash" >"$tree/mingpg/bin/bash"
      printf '#!%s\nPATH="%s" exec -a bash %s "$@"\n' "$real_bash" "$tree/mingpg/bin" "$real_bash" >"$tree/bin/bash"
      chmod +x "$tree/bin/bash" "$tree/mingpg/bin/bash"
      path_override="$tree/bin"
      ;;
    no-symkey-cache) stub_env="STUB_GPG_NO_SYMCACHE=0" ;;
    dry-run) ;;
    dry-run-plaintext) key="" allow="1" ;;
    rsync-fail) stub_env="STUB_RSYNC_STATUS=23" ;;
    ssh-fail) stub_env="STUB_SSH_STATUS=255" ;;
    encrypt-fail) stub_env="STUB_GPG_FAIL=1" ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
  write_env "$node" "$remote" "$key" "$allow"
  print_env
}

main "$@"
