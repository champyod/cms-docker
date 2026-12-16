#!/usr/bin/env bash
# The `backup` class's sandbox tree: a throwaway copy of the `make backup` recipe body (the shell
# reference, taken from the Makefile while it was still the dispatcher), the host backup script the
# recipe falls back to, and stubs on PATH so no row can reach a real docker daemon or dump a real
# database.
#
# The reference is the recipe body extracted at the time the capture is taken — the recipe's own
# `@if docker ps … | grep -q "^cms-monitor$" … elif [ -x scripts/__backup.sh ] … else …` logic with
# the Make's `$$` unescaped to `$` — and `ref` on each row names that extracted script. It lives in
# the tree only; the check side never runs it (the binary is the answer under test).
#
# # Usage: sandbox.sh <scenario>, one of
#   monitor          docker ps lists cms-monitor; the stub docker exec exits $STUB_DOCKER_CODE
#   no-monitor-script  docker ps empty; scripts/__backup.sh present (executable)
#   no-monitor-no-script  docker ps empty; no scripts/__backup.sh
#   no-script-non-exec   script present but not executable -> not found branch
#   backup-host-dir  docker ps empty; BACKUP_HOST_DIR set in the row env
#   monitor-exit7    docker ps lists cms-monitor; the docker exec stub exits 7
#   monitor-prefix   docker ps lists cms-monitor-2 only (must not match the anchored grep)
#   no-docker        docker is absent from PATH; script present -> falls to the host branch
#   host-exit7       docker ps empty; scripts/__backup.sh stub exits 7
#
# Prints one NAME=value per line; the tree path is on the line `TREE=<path>`.
#
# Stub switches the row's environment carries:
#   STUB_DOCKER_PS   space-joined container names the stub docker `ps` prints
#   STUB_DOCKER_CODE the stub docker `exec` exit code (default 0)
#   STUB_SCRIPT_CODE the stub host script's exit code (default 0)
#   STUB_LOG         the file the stubs append one line per call to (argv only; used as `order`)

set -euo pipefail
LC_ALL=C
export LC_ALL

fail() {
  echo "backup sandbox: $1" >&2
  exit 2
}

tree=""
make_tree() {
  tree="$(mktemp -d)"
  mkdir -p "$tree/scripts" "$tree/bin"
  write_reference
  cat >"$tree/scripts/__backup.sh" <<'SCRIPT'
#!/usr/bin/env bash
printf 'backup-script %s\n' "$*"
exit "${STUB_SCRIPT_CODE:-0}"
SCRIPT
  chmod +x "$tree/scripts/__backup.sh"
}

# The reference: the `backup:` recipe body from the Makefile, with `$$` unescaped to `$`, written to
# `$tree/ref.sh` so a row's `ref` can name it. Only the command line is kept — the recipe is one
# `@if … fi` run by make's shell.
write_reference() {
  cat >"$tree/ref.sh" <<'RECIPE'
if docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^cms-monitor$"; then
	docker exec cms-monitor /usr/local/bin/cms-backup.sh
elif [ -x scripts/__backup.sh ]; then
	echo "cms-monitor not running, running backup script directly..."
	BACKUP_HOST_DIR="${BACKUP_HOST_DIR:-$(pwd)/backups}"
	./scripts/__backup.sh --root "$BACKUP_HOST_DIR"
else
	echo "ERROR: cms-monitor not running and scripts/__backup.sh not found or not executable." >&2
	exit 1
fi
RECIPE
  chmod -x "$tree/ref.sh"
}

stub() {
  printf '#!/usr/bin/env bash\n%s\n' "$(cat)" >"$1"
  chmod +x "$1"
}

install_docker_stub() {
  stub "$tree/bin/docker" <<'STUB'
log="${STUB_LOG:-/dev/null}"
printf 'docker %s\n' "$*" >>"$log"
case "${1:-}" in
  ps)
    [[ -z "${STUB_DOCKER_PS:-}" ]] || printf '%s\n' $STUB_DOCKER_PS
    exit 0
    ;;
  exec)
    exit "${STUB_DOCKER_CODE:-0}"
    ;;
esac
exit 1
STUB
}

# A minimal PATH holding the coreutils the recipe's own lines need (`bash`, `grep`, `pwd`, `env`,
# `printf` …) with no `docker`, so a row that asks what happens when docker cannot be run never
# reaches the box's real daemon.
install_minbin() {
  local tool path
  mkdir -p "$tree/minbin"
  for tool in bash sh dirname basename pwd cat grep sed tr head tail env printf test; do
    path="$(command -v "$tool" 2>/dev/null || true)"
    [[ -n "$path" ]] || continue
    ln -sf "$path" "$tree/minbin/$tool"
  done
}

print_env() {
  printf 'TREE=%s\n' "$tree"
  printf 'STUB_LOG=%s\n' "$tree/order"
  printf 'STUB_DOCKER_PS=%s\n' "$1"
  printf 'STUB_DOCKER_CODE=%s\n' "${2:-0}"
  printf 'STUB_SCRIPT_CODE=%s\n' "${3:-0}"
}

# The `backup-host-dir` scenario carries its own `BACKUP_HOST_DIR` through `STUB_ENV` (a path inside
# the tree, so the two sides of a row print the same `<tree>`-normalised root).
print_host_dir_env() {
  printf 'STUB_ENV=BACKUP_HOST_DIR=%s/host-backups\n' "$tree"
}

main() {
  local scenario="${1:-}"
  [[ -n "$scenario" ]] || fail "usage: sandbox.sh <scenario>"
  make_tree
  install_docker_stub
  case "$scenario" in
    monitor) print_env cms-monitor 0 0 ;;
    monitor-exit7) print_env cms-monitor 7 0 ;;
    monitor-prefix) print_env cms-monitor-2 0 0 ;;
    no-monitor-script) print_env "" 0 0 ;;
    no-monitor-no-script)
      rm -f "$tree/scripts/__backup.sh"
      print_env "" 0 0
      ;;
    no-script-non-exec)
      chmod -x "$tree/scripts/__backup.sh"
      print_env "" 0 0
      ;;
    backup-host-dir)
      print_env "" 0 0
      print_host_dir_env
      ;;
    host-exit7) print_env "" 0 7 ;;
    no-docker)
      rm -f "$tree/bin/docker"
      install_minbin
      print_env "" 0 0
      printf 'CMS_SANDBOX_STUB_PATH=%s\n' "$tree/minbin"
      ;;
    *) fail "unknown scenario: $scenario" ;;
  esac
}

main "$@"
