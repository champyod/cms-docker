# CMS Docker Deployment

Scalable, containerized deployment for the [Contest Management System (CMS)](https://github.com/cms-dev/cms).

> **📚 New to CMS?** Check out our [**Step-by-Step Tutorial**](docs/TUTORIAL.md) for a complete walkthrough!

---

## Choose Your Deployment Path

| Path | Command | Best for |
|------|---------|----------|
| **1. One-stop script** ⭐ | `./cms` | Everyone. Zero-arg full bootstrap, resumable |
| **2. Pre-built images** | `./cms config sync && make core ...` | Fast production deploys |
| **3. Build from source** | `./cms config sync && DEPLOYMENT_TYPE=src make core ...` | Custom CMS patches / air-gapped |
| **4. Raw docker compose** | `docker compose --profile core up -d --build` | Compose-native workflows |

All four paths share one config step (`./cms config sync`) and one consolidated
[`docker-compose.yml`](docker-compose.yml) with service profiles
(`core`, `admin`, `contest`, `worker`, `monitor`).

---

## 0. Prerequisites

```bash
git clone https://github.com/champyod/cms-docker.git
cd cms-docker
# CMS Python source is vendored in src/ — no submodule step needed.

# Linux worker hosts additionally need (once, root):
sudo ./scripts/__worker_cgroup_setup.sh     # prepares isolate cgroup path
```

Requirements: Docker Engine + compose plugin, ~8 GB free disk for images,
bash. The `./cms` entrypoint already carries the executable bit in git;
if a checkout loses it: `chmod +x cms`.

---

## 1. One-Stop Script (Recommended)

`./cms` walks the entire lifecycle and stops loudly at the first real
problem, telling you how to fix it:

```
prereqs → env → core → cms-init → prisma-sync → admin
        → contest (+ sample import if DB empty) → worker → monitor
        → superadmin prompt → health matrix summary
```

```bash
chmod +x cms          # only needed if the bit was lost in transfer
./cms                 # everything, interactive where it matters
```

Useful variants:

```bash
./cms --yes                  # non-interactive (CI): prints manual cmds instead of prompting
./cms --skip worker,monitor  # partial bring-up; every step is idempotent — re-run resumes
./cms --no-sample            # don't import examples/contests.yaml into an empty DB
./cms --no-tui               # force plain CLI mode (skip TUI routing — for scripting/SSH)
make setup                   # same thing via Makefile (CMS_ARGS="--no-sample" make setup)
```

Deployment mode is picked from `DEPLOYMENT_TYPE` in `config.toml` `[admin]`
(`img` = pull pre-built images from GHCR, `src` = build locally).
Override per-invocation with `DEPLOYMENT_TYPE_OVERRIDE=src ./cms`.

---

## 2. Manual: Pre-Built Images

Fastest production path — pulls versioned images from GHCR.

```bash
cp config.toml.example config.toml   # then edit credentials!
./cms config sync                    # generate .env, render configs, run preflight gate

make pull                            # fetch all stack images
make core                            # database + RPC services (health-gated)
make cms-init                        # create/patch DB schema
make admin-create                    # interactive superadmin
make prisma-sync                     # sync Admin Panel schema
make contest admin infra
make worker                          # needs host cgroup prep (see Prerequisites)
```

> **Upgrading from an `.env.*`-based setup?** There is now a single generated `.env` — `./cms config sync` overwrites it from `config.toml`. Values that only lived in `.env.*` are imported by `./cms config sync` — copied into `.env`, promoted into `config.toml`, and the split file is then removed. Still, set new or changed values in `config.toml`.

## 3. Manual: Build From Source

Builds the CMS image locally from `src/` (all grading languages included).
Set it once in `config.toml` `[admin]` (`DEPLOYMENT_TYPE = "src"`) or per-command:

```bash
cp config.toml.example config.toml   # then edit credentials!
./cms config sync

DEPLOYMENT_TYPE=src make core       # builds + starts core stack
make cms-init
make admin-create
DEPLOYMENT_TYPE=src make admin contest worker infra
```

Legacy `*-img` targets still work as deprecated aliases and now force
image mode regardless of `DEPLOYMENT_TYPE`.

## 4. Manual: Raw Docker Compose

The single `docker-compose.yml` exposes five profiles. Cross-stack
dependencies are health-gated, so activate prerequisite profiles together:

```bash
set -a; source .env; set +a    # or export your values

# Core first (creates shared network/volumes):
docker compose --profile core up -d --build

# Contest stack (core is its dependency — include both profiles):
docker compose --profile core --profile contest up -d --build

# Worker (host cgroup prep required) / Monitor:
docker compose --profile worker up -d
docker compose --profile monitor up -d
```

Image-vs-source is controlled by `IMG_TAG` + each service's
`build:` block: add `--build` to compile from source, use
`pull` + `up -d --no-build` for registry images.

---

## Updating an Existing Deployment

Pick by scenario:

### Config changes only (passwords, ports, contest ID, limits)
```bash
./cms update        # interactive wizard over every managed variable
# or edit config.toml, then:
./cms               # idempotent re-run: regenerates configs, recreates changed containers
```

### Repair broken/missing config non-interactively
```bash
./cms fix           # restores missing secrets, fixes insecure defaults
```

### Platform update (new code / new images)
```bash
git pull
./cms update-server     # safe path: preflight -> auto-backup -> rolling recreate -> health verify
                        # records old image digests + git HEAD to /tmp/cms-update-*.txt for manual rollback
./cms doctor            # post-check if you skipped it inside update-server
```

### Rollback
`update-server` never auto-reverts. On failed health checks it prints the
recorded digests; restore with:
```bash
git checkout <recorded_git_head>
docker compose -f docker-compose.yml --profile <stack> pull   # or retag digests
docker compose -f docker-compose.yml --profile core --profile <stack> up -d --no-build --force-recreate
# database rollback: scripts/__backup.sh output + scripts/__restore.sh <dump>
```

### Data safety
Schema-affecting updates are covered by the automatic backup taken before
any container is recreated (`make backup` equivalent). Test restorability
anytime with `./cms backup drill`.

---

## `./cms` Command Reference

One control plane for everything. Zero-arg = full bootstrap; subcommands
below map 1:1 onto the Makefile and helper scripts.

| Command | Purpose |
|---------|---------|
| `./cms` | Full bootstrap lifecycle (idempotent, resumable) |
| `./cms setup` | First-time guided setup — fresh install **or** update wizard on existing installs |
| `./cms update` | Interactive configuration wizard (any managed variable) |
| `./cms update all` | Alias for `update-server` — full server update |
| `./cms fix` | Non-interactive repair of missing/insecure config |
| `./cms deploy <stack> [--img]` | Start one stack (`core/admin/contest/worker/infra`) or `all`; `--img` forces registry images |
| `./cms stop [stack]` / `clean [stack]` / `pull [stack]` | Lifecycle per stack or all |
| `./cms db init\|reset\|clean\|sync\|migrate` | Database shortcuts (init schema, full reset, wipe, Prisma sync, and migrate the active DB: schema + roles + RLS) |
| `./cms db use <profile>` | Point the deployment at a different database — rewrites `ACTIVE_DATABASE`, runs `./cms config sync`, restacks what is running |
| `./cms db create <name>` / `./cms db rename <old> <new>` | Create or rename a database in the running `cms-database` container. **Stops `cms-database`** for the length of the statement — no role on this cluster holds `CREATEDB`, so it runs in single-user mode — then starts it again. `--dry-run` first, then `CONFIRM_DB_ADMIN=yes` or type `yes`. Neither touches the schema or the config: after `create` run `./cms db use <profile>` then `./cms db migrate`; after `rename` repoint every `[db_<profile>]` `POSTGRES_DB`, run `./cms config sync`, then `./cms deploy core`. See [`docs/DB-ROTATION.md`](docs/DB-ROTATION.md) |
| `./cms admin-create` | Create a superadmin interactively |
| `./cms status` | Live service status dashboard |
| `./cms monitor` | Monitoring/backup operations UI |
| `./cms backup [drill\|offsite]` | Full backup now; `drill` proves the restore path; `offsite` syncs to a remote backup node |
| `./cms restore <archive>` | Restore a backup archive into a scratch container |
| `./cms secrets rotate\|audit\|generate` | Rotate weak/default secrets (apply guarded), audit current values, generate new |
| `./cms doctor` | Preflight checks only (disk, secrets, ports, cgroup) |
| `./cms test` | Smoke-test: boot stacks headless, verify healthchecks, teardown |
| `./cms worker` / `edit` | Fleet TUI: list/add/edit/delete workers, live status, batch deploy |
| `./cms worker deploy [spec]` / `stop [spec]` | Deploy/stop all fleet entries — or a spec like `4-7` or `4,5,6` |
| `./cms worker attach [spec host port]` | Attach a remote worker box: registry-only rows + worker-side setup block |
| `./cms worker cgroup` | Prepare host cgroups for the isolate sandbox |
| `./cms contest create <yaml...>` | Batch-create contests from YAML/JSON |
| `./cms funnel setup\|passwd\|remove\|status` | Public ts.net access behind basic auth — no tailnet needed |
| `./cms domain setup\|status\|renew\|preflight` | HTTPS domain lifecycle for `DOMAIN_NAME` (TLS certs + Nginx) |
| `make edge` | Default edge: Caddy + CrowdSec + AppSec on host 80/443; `PROXY_MODE=external` prints the reverse-proxy header contract |
| `make edge-stop` / `make edge-clean` | Stop / remove the Caddy edge stack |
| `./cms config sync [--dry-run]` / `edit` / `show` | Generate `.env` (+ `admin-panel/.env`) + `cms.toml` from `config.toml` / open it in `$EDITOR` / print it |
| `./cms update-server` | Safe server update: preflight → backup → rolling recreate → verify |

Global bootstrap flags: `--yes` (non-interactive), `--skip <a,b>`,
`--no-sample`, `--no-tui` (force plain CLI).

---

## Access Points

| Service | URL | Notes |
|---------|-----|-------|
| Modern Admin Panel (Next.js) | http://localhost:8891 | Manage everything here |
| Contestant Interface | http://localhost:8888 | Per-contest port via `CONTEST_ID` |
| Classic Admin Panel | http://localhost:8889 | Legacy Python UI |
| Ranking | http://localhost:8890 | Live scoreboard |

---

## Tailscale-Only Admin & Ranking Access (HTTPS)

Recommended exposure for admin/classic/ranking UIs: hide their raw ports
and reach them through your tailnet with automatic TLS.

### 1. Stop exposing raw ports
In `config.toml` bind all three services to loopback only:

```
ADMIN_NEXT_LISTEN_ADDRESS = "127.0.0.1"   # admin panel  :8891
ADMIN_LISTEN_ADDRESS = "127.0.0.1"        # classic admin :8889
RANKING_LISTEN_ADDRESS = "127.0.0.1"      # ranking      :8890
```
Then `./cms config sync && ./cms deploy admin --img` (recreates with new binds).

### 2. Pick exposure per UI with one TUI

`./cms expose` opens an interactive matrix over all five UIs
(contest-web, nginx-front, classic-admin, ranking, admin-panel):

```
 sel  service         wiring (sel → active)        port    url hint
 >    contest-web     local      → public          8888   http://<host>: 8888
      classic-admin   ts-https   → local           8889   https://<node>.ts.net:8844
 ...
```

Cycle each row through **local** (127.0.0.1) · **public** (0.0.0.0) ·
**ts-http** (bound to your tailscale IP — WireGuard-encrypted plain HTTP)
· **ts-https** (loopback + automatic browser TLS via tailscale serve),
then ⏎ applies it and offers stack recreation.

> **Does ts-https need the tailscale IP?** No. The backend stays on
> loopback; `tailscale serve` publishes it at
> `https://<node>.<tailnet>.ts.net:<port>` with the node's auto-renewed
> certificate. The IP form is only used by the separate *ts-http* mode.

### 3. Or front them with Tailscale HTTPS directly (free plan OK)

One command registers all three listeners and can hide the raw ports:

```bash
./cms tailscale setup --hide-ports   # serves + rebinds config.toml to loopback
./cms deploy admin --img             # apply the new binds
./cms tailscale status               # inspect listeners + mapping
./cms tailscale remove               # undo
```

Manual equivalent, if you prefer:

```bash
sudo tailscale serve --bg --https=8843 http://127.0.0.1:8891   # admin panel
sudo tailscale serve --bg --https=8844 http://127.0.0.1:8889   # classic admin
sudo tailscale serve --bg --https=8845 http://127.0.0.1:8890   # ranking
tailscale serve status
```

Bootstrap automation: set `TAILSCALE_SERVE=1` in `config.toml` and every
`./cms` run re-registers the listeners automatically after the admin stack
is healthy.
Browse to `https://<machine>.<tailnet>.ts.net:8843/` etc.
Certificates issue and renew automatically per machine.

**Free-plan limit?** The TLS certificate is issued **per machine**, not per
service — one node cert covers unlimited HTTPS listeners/ports. Portainer
on another node uses its own cert; even on this node extra `serve` entries
are free. No 3-service cap exists.

Traffic inside the tailnet is WireGuard-encrypted end-to-end regardless.

### Remote worker machines

On the main server, attach the worker box — this writes registry-only
rows and prints the worker-side setup block:

```bash
./cms worker attach 4-7 WORKER-BOX-IP 26004
```

On the worker host (this repository checked out), add the printed WORKER_N
entries to `config.toml` [worker] section, then sync and deploy:

```bash
./cms config sync && ./cms worker deploy all && ./cms worker list
```

Contest web stays public through `cms-nginx-contest` (enable TLS there via
`ENABLE_TLS=true` when a public domain + certs are available).

---

## Validation & Operations

```bash
make preflight     # disk floor (3 GB), secrets, ports, cgroup — fails loudly
make lint          # shellcheck + hadolint + yamllint + compose config validation
make smoke-test    # boot stacks headless, poll healthchecks, teardown (keeps volumes)
make backup        # full pg_dump (-Fc, incl. large objects) + volume tar + manifest
scripts/__restore.sh <dump>            # restore into scratch container (never live w/o --force)
scripts/__backup_drill.sh                # end-to-end restore proof
make db-clean      # FULL RESET: down -v across all profiles
```

Backups land in `./backups/{db,volumes}` with SHA256 sidecars and a
rotation policy (count/age/size) enforced by the monitor container.

---

## Architecture

One [`docker-compose.yml`](docker-compose.yml), six profiles:

| Profile | Services |
|---------|----------|
| `core` | PostgreSQL · LogService · ResourceService · ScoringService · CheckerService |
| `admin` | AdminPanelNext (:8891) · AdminWebServer (:8889) · RankingWebServer (:8890) |
| `contest` | ContestWebServer (:8888+) · EvaluationService · ProxyService · redis-rate-limit |
| `proxy` | Optional contest nginx front — publishes no host port until `NGINX_BIND_IP` is set |
| `edge` (compose file) | Default Caddy + CrowdSec + AppSec edge — see [docs/EDGE-PROXY.md](docs/EDGE-PROXY.md) |
| `worker` | Sandboxed isolate workers (`WORKER_SHARD` unique per instance) |
| `monitor` | Health/backups/Discord alerting (non-root, docker.sock via `DOCKER_GID`) · scheduler |

Startup ordering is healthcheck-gated (`depends_on: condition:
service_healthy`) — no sleep hacks. Shared resources are plain named
volumes/network declared once; no `external:` coupling between stacks.

### Multi-Contest & Remote Workers
* Set `CONTEST_ID` in `config.toml` `[contest]` — the only source of truth, and
  where the admin panel writes it. Ports follow `CONTEST_PORT_EXTERNAL`.
* Remote workers: point `config.toml` [worker] `CORE_SERVICES_HOST` /
  `POSTGRES_*` at the main host, keep RPC bindings on the inner peer address
  (`INNER_IP` in [core]), then `make worker` on that machine.
* Batch-create contests:
  `./scripts/__create_contests.sh -f examples/contests.yaml`
  (names must be codename-safe: `[A-Za-z0-9_-]`).

---

## Configuration Files

| File | Purpose |
|------|---------|
| `config.toml` | **Source of truth** — all config (edit this) |
| `.env` | Generated from `config.toml` by `./cms config sync` — do not edit directly (overwritten on every sync) |
| `config/cms.toml` | Rendered CMS config — created from `config/cms.sample.toml` by `./cms config sync`, which then updates it in place; containers always reach the DB as `database:5432` over the compose network |

Secrets hygiene: generated files are chmod 600 on POSIX filesystems
(NTFS mounts ignore chmod — preflight detects this and skips the check);
preflight hard-fails on placeholder/default secrets with fix instructions.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Preflight aborts with placeholder-secret message | Fill real values in `config.toml`, re-run `./cms config sync` |
| `worker` exits citing `ISOLATE_CGROUP_PATH` | Run `sudo ./scripts/__worker_cgroup_setup.sh` once on that host |
| Monitor can't reach docker.sock | Set `DOCKER_GID` in `config.toml` [infra] to `stat -c %g /var/run/docker.sock`, then `./cms config sync` |
| CWS logs "no contest with the specified id" | Import a contest or align `CONTEST_ID`: `./scripts/__create_contests.sh -f examples/contests.yaml` |
| Config changes not applying | `./cms config sync` updates an existing `config/cms.toml` in place; delete it to regenerate it from `config/cms.sample.toml` |
| Disk near-full during pulls | Images total ≈ 6–7 GB; preflight aborts under 3 GB free — prune with `docker system df` guidance |

## Useful References

| Doc | Purpose |
|-----|---------|
| [docs/TUTORIAL.md](docs/TUTORIAL.md) | Step-by-step first contest walkthrough |
| [docs/QUICKREF.md](docs/QUICKREF.md) | Command cheat sheet for daily operations |
| [docs/ACCESS-CONFIGURATION.md](docs/ACCESS-CONFIGURATION.md) | Binding IPs, ports, and exposure modes |
| [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) | External dependencies and versions |
| [docs/acme-challenges.md](docs/acme-challenges.md) | ACME challenge, CA, cert import and renewal |
| [docs/optional-features.md](docs/optional-features.md) | HSM, Vault, DNSSEC/CAA, mTLS, rate limiting, monitoring stack |
| [docs/waf-tuning.md](docs/waf-tuning.md) | WAF (ModSecurity CRS) enablement and tuning |
| [docs/csp-implementation.md](docs/csp-implementation.md) | Content-Security-Policy details |
| [docs/dnssec-caa-guide.md](docs/dnssec-caa-guide.md) | DNSSEC + CAA record setup |
| [docs/EDGE-PROXY.md](docs/EDGE-PROXY.md) | Default Caddy + CrowdSec + AppSec edge, drop-ins, trusted proxies and external-proxy mode |
| [docs/WORKER-SETUP.md](docs/WORKER-SETUP.md) | Remote worker host preparation, step by step |
| [docs/SERVICE_GUIDE.md](docs/SERVICE_GUIDE.md) | Service dependencies and restart ordering |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Extended troubleshooting beyond the table above |
| [docs/PORTAINER-GUIDE.md](docs/PORTAINER-GUIDE.md) | Managing the stack from Portainer |

Historical release notes: [docs/RELEASE_NOTES_v1.1.2.md](docs/RELEASE_NOTES_v1.1.2.md).

## License

AGPL-3.0 (Derived from CMS)
