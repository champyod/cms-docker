#!/usr/bin/env bash
# tests/test_owner_url.sh — pin the three Makefile helper answers, now Rust (`cms-tool`):
# `owner-url` builds the container and host URLs and refuses an unknown mode, `admin-container`
# follows the running colour rather than a hardcoded one, and `resolve` shares that answer.
# WHY the binary: `scripts/__owner_url.sh`, `scripts/__admin_container.sh` and
# `scripts/__resolve_tool.sh` are retired; `cms-tool` answers them and the Makefile calls
# `./cms tool …`.
set -uo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
readonly REPO_ROOT
readonly TOOL_BIN="$REPO_ROOT/backend/target/debug/cms-tool"
pass=0 fail=0
ok() { printf '  ok   %s\n' "$1"; pass=$((pass + 1)); }
no() { printf '  FAIL %s\n' "$1"; fail=$((fail + 1)); }

if [[ ! -x "$TOOL_BIN" ]]; then
  ( cd "$REPO_ROOT/backend" && cargo build -q -p cms-cli --bin cms-tool ) || exit 1
fi
[[ -x "$TOOL_BIN" ]] || { printf 'FAIL: %s was not built\n' "$TOOL_BIN" >&2; exit 1; }

# A throwaway tree holding nothing but the binary's environment; the binary reads `.env` from
# `CMS_REPO_ROOT` (or its cwd), never from the checkout under test.
TREE="$(mktemp -d)"
trap 'rm -rf "$TREE"' EXIT

url() { # url <mode> [env assignments...]
  local mode="$1"; shift
  ( cd "$TREE" && env -i PATH="$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$TREE" "$@" \
      "$TOOL_BIN" owner-url "$mode" )
}

printf '\nthe container side addresses the compose service\n'
out="$(url container ADMIN_MIGRATE_PASSWORD=p POSTGRES_DB=d)"
[[ "$out" == postgresql://cms_platform_migrator:p@database:5432/d ]] && ok "container URL" || no "container URL was: $out"

printf '\nthe host side addresses the published interface, never localhost\n'
out="$(url host ADMIN_MIGRATE_PASSWORD=p POSTGRES_DB=d DB_BIND_IP=203.0.113.10 POSTGRES_PORT_EXTERNAL=5432)"
[[ "$out" == postgresql://cms_platform_migrator:p@203.0.113.10:5432/d ]] && ok "uses DB_BIND_IP" || no "host URL was: $out"
[[ "$out" != *localhost* ]] && ok "never says localhost" || no "still says localhost"

printf '\nand falls back to loopback only when nothing binds elsewhere\n'
out="$(url host ADMIN_MIGRATE_PASSWORD=p POSTGRES_DB=d)"
[[ "$out" == postgresql://cms_platform_migrator:p@127.0.0.1:5432/d ]] && ok "loopback default" || no "default was: $out"

printf '\nthe tree .env is sourced and wins over the inherited value\n'
printf 'POSTGRES_DB="envdb"\nADMIN_MIGRATE_PASSWORD="envpass"\nPOSTGRES_MIGRATE_USER="migrator"\n' >"$TREE/.env"
out="$(url host POSTGRES_DB=inherited_db ADMIN_MIGRATE_PASSWORD=inherited_pass POSTGRES_MIGRATE_USER=inherited_user)"
[[ "$out" == postgresql://migrator:envpass@127.0.0.1:5432/envdb ]] && ok ".env wins" || no "url was: $out"
rm -f "$TREE/.env"

printf '\nan unknown mode is refused in the script words\n'
err="$( ( cd "$TREE" && env -i PATH="$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$TREE" "$TOOL_BIN" owner-url nope ) 2>&1 >/dev/null )"
code=$?
[[ "$code" == 2 ]] && ok "exit 2" || no "exit was $code"
[[ "$err" == "usage: __owner_url.sh <container|host>" ]] && ok "usage line" || no "usage was: $err"

printf '\nthe Makefile no longer builds the URL inline\n'
MK="$REPO_ROOT/Makefile"
if grep -q './cms tool owner-url host' "$MK" && ! grep -q 'OWNER_URL_LOCAL="postgresql://\$\${POSTGRES_USER' "$MK"; then
  ok "delegates to the Rust tool verb"
else
  no "the inline URL is still there, or the Makefile no longer asks ./cms tool owner-url"
fi

printf '\nthe exec target follows the deployment, not a hardcoded colour\n'
STUB="$TREE/bin"
mkdir -p "$STUB"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" %s\n' "" > "$STUB/docker"
chmod +x "$STUB/docker"

pick() { env -i PATH="$STUB:$PATH" HOME="${HOME:-/tmp}" CMS_REPO_ROOT="$TREE" "$@" "$TOOL_BIN" admin-container; }

# colour A stopped, colour B serving — the exact state of a blue-green deploy before a swap
printf '#!/usr/bin/env bash\necho cms-admin-panel-next-b\n' > "$STUB/docker"; chmod +x "$STUB/docker"
out="$(pick)"
[[ "$out" == "cms-admin-panel-next-b" ]] && ok "picks the running colour B" || no "picked: $out"

# colour A serving
printf '#!/usr/bin/env bash\necho cms-admin-panel-next\n' > "$STUB/docker"; chmod +x "$STUB/docker"
out="$(pick)"
[[ "$out" == "cms-admin-panel-next" ]] && ok "picks the running colour A" || no "picked: $out"

# both serving: colour A first — the order the candidate list tries
printf '#!/usr/bin/env bash\necho cms-admin-panel-next\necho cms-admin-panel-next-b\n' > "$STUB/docker"; chmod +x "$STUB/docker"
out="$(pick)"
[[ "$out" == "cms-admin-panel-next" ]] && ok "colour A wins when both run" || no "picked: $out"

# nothing running: a name is still printed so callers can explain themselves
printf '#!/usr/bin/env bash\nexit 0\n' > "$STUB/docker"; chmod +x "$STUB/docker"
out="$(pick)"
[[ "$out" == "cms-admin-panel-next" ]] && ok "defaults when nothing runs" || no "picked: $out"

# an explicit override wins
out="$(pick CMS_ADMIN_CONTAINER=weird-name)"
[[ "$out" == "weird-name" ]] && ok "override wins" || no "picked: $out"

# and the tool resolver uses the same answer rather than its own copy: with colour B running, the
# resolver's first container probe execs into colour B. The stub docker logs its argv on STUB_LOG.
printf '#!/usr/bin/env bash\nprintf "docker %%s\\n" "$*" >>"$STUB_LOG"\ncase "${1:-}" in ps) echo cms-admin-panel-next-b ;; esac\nexit 1\n' > "$STUB/docker"
chmod +x "$STUB/docker"
log="$TREE/resolve.log"
( cd "$TREE" && env -i PATH="$STUB:$PATH" HOME="${HOME:-/tmp}" STUB_LOG="$log" CMS_REPO_ROOT="$TREE" \
    "$TOOL_BIN" resolve prisma ) >/dev/null 2>&1 || true
if grep -q 'docker exec cms-admin-panel-next-b ' "$log"; then
  ok "the resolver shares the same answer"
else
  no "the resolver did not probe the running colour"
fi
if grep -q 'admin::answer' "$REPO_ROOT/backend/crates/cms-cli/src/tool/resolve.rs" &&
   grep -q 'pub const CANDIDATES' "$REPO_ROOT/backend/crates/cms-cli/src/tool/admin.rs"; then
  ok "the resolver reads the one admin-container table"
else
  no "the resolver keeps its own container name"
fi

printf '\nPASS: %d  FAIL: %d\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
