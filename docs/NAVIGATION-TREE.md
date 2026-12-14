# NAVIGATION-TREE — cms-re-catalog (3 surfaces side by side)

> **Security module:** see `docs/SECURITY-MODULE.md` for the panel's security surface, its permission groups and the host agent that applies unbans and renewals.

Read-only audit. Markers: `[cms]` = `./cms` (bash + Rust CLI + Rust TUI) · `[panel]` = Next.js `admin-panel/` · `[py]` = vendored Python admin. `✗` = surface lacks the node.

Rule measured: **siblings reachable · back = parent (exactly one level) · home always reachable.**

## 1. Union tree (primary artefact)

```
HOME / Dashboard / Overview ─────────────────────────────── [cms][panel][py]
│   [cms]  TUI route Dashboard (tui/app/route.rs:5; key `1` tui/mod.rs:64)
│   [panel] /[locale] (app/[locale]/(authenticated)/page.tsx)
│   [py]   / (handlers/__init__.py:111)
│
├─ Contest
│   ├─ Contests list ─────────────────────────────────────── [cms~][panel][py]
│   │     [cms]  action-only: Stacks▸Deploy Contest (menus.rs:56);
│   │            System▸Create Contest (menus.rs:260); CLI `contest create`
│   │     [panel] /contests (ROUTE_REGISTRY `contests.list`) ▸ /contests/[id]
│   │     [py]   /contests (handlers/__init__.py:124) ▸ /contest/<id>
│   ├─ Tasks ─────────────────────────────────────────────── [✗][panel][py]
│   ├─ Submissions ───────────────────────────────────────── [✗][panel][py]
│   ├─ Users / Participants ──────────────────────────────── [✗][panel][py]
│   ├─ Teams ─────────────────────────────────────────────── [✗][panel][py]
│   └─ Contest scope (ranking|users|tasks|announcements|questions|submissions)
│                                                            [✗][panel][py] base.html:221-234
│
├─ Identity & authority
│   ├─ Admins / Superadmin ───────────────────────────────── [cms][panel][py]
│   │     [cms]  Bootstrap▸Create Superadmin (menus.rs:270); CLI `admin-create`
│   │     [panel] /administration/admins (ROUTE_REGISTRY `administration.admins`)
│   │     [py]   /admins — greeting link ONLY (base.html:71)
│   ├─ Groups ────────────────────────────────────────────── [✗][panel][✗ py]
│   ├─ Permissions ───────────────────────────────────────── [✗][✗][py assign-only]
│   └─ Overrides ─────────────────────────────────────────── [✗][✗][py assign-only]
│
├─ Infrastructure
│   ├─ Worker fleet ──────────────────────────────────────── [cms][✗][✗]
│   ├─ Stacks deploy / stop / clean / pull ───────────────── [cms][✗][✗]
│   ├─ Containers ────────────────────────────────────────── [✗][panel][✗]
│   ├─ Resources / service status ────────────────────────── [cms][panel][py]
│   ├─ Monitoring ────────────────────────────────────────── [cms][✗][✗]
│   ├─ Ranking ───────────────────────────────────────────── [cms~][panel][py]
│   ├─ Backups ───────────────────────────────────────────── [cms][panel][✗]
│   ├─ Maintenance / update ──────────────────────────────── [cms][panel][✗]
│   ├─ Domain / TLS / Funnel / Tailscale / Expose ────────── [cms][✗][✗]
│   └─ Config / Secrets ──────────────────────────────────── [cms][panel][✗]
│
├─ Appearance ────────────────────────────────────────────── [✗][panel][✗]
├─ Audit log ─────────────────────────────────────────────── [✗][panel][✗]
├─ Search ────────────────────────────────────────────────── [✗][panel*][✗]   (*URL only)
├─ Logs ──────────────────────────────────────────────────── [cms][panel~][✗]
├─ Documentation ─────────────────────────────────────────── [✗][panel][✗]
└─ Sessions (Login/Logout) ────────────────────────────────── [✗][panel][py]
```

## 2. Per-surface trees (where they diverge)

```
[cms] ./cms — TUI 10 flat sibling routes; menu entries are ACTIONS, not pages
Dashboard ─┬─ Stacks      (menus.rs:140)  ← Deploy/Stop/Clean/Pull × 5 stacks (menus.rs:52-138)
 (home,    ├─ Database    (menus.rs:147)
  key 1)   ├─ Worker      (menus.rs:156)  ← top-level, while admin/contest are NOT
           ├─ Ingress     (menus.rs:175)  ← includes Expose Wizard (menus.rs:188) ← BROKEN
           ├─ Config      (menus.rs:208)
           ├─ Backup      (menus.rs:244)
           ├─ System      (menus.rs:253)  ← Live Status, Monitor UI, Create Contest
           ├─ Bootstrap   (menus.rs:264)
           └─ Logs        (key 0/l)       ← auto-pushed after any capture_output action
Siblings: all 10 reachable from any page by number key (tui/mod.rs:64-101) ✅
Back: Esc → pop_route → parent (tui/mod.rs:58, app/state.rs:98) ✅   Home: key `1` ✅

[panel] Next.js — ONE assembled route manifest; every surface is a filtered view of it
  Source of truth: src/lib/navigation/registry.ts (ROUTE_REGISTRY) + 4 domain slices
    43 descriptors, all enabled: 18 pages · 5 record landings · 19 nested tabs · 1 search
  Single permission predicate: isRoutePermitted(descriptor, effective)   (permissions.ts)
  Single path builder:     buildRoute(locale, routeId, params)          (routes.ts)
  Single legacy resolver:  resolveLegacyRedirect(locale, path, effective) (redirects.ts)
  Declared surfaces: sidebar · mobile-primary · mobile-more · palette · search ·
                     shortcuts · tabs · breadcrumbs
  Sidebar / mobile More / palette / shortcuts / tabs all call visibleRoutes(effective, surface)
  Groups: direct · people · evaluation · administration · infrastructure · system
  mobile-primary (approved order): Home · Contests · Tasks · People
  Search: palette + search page + shortcuts ONLY — never sidebar, never the mobile bar
  Canonical module paths:
    /contests · /tasks · /people/users · /people/teams · /evaluation/submissions ·
    /evaluation/lanes · /administration/{admins,groups,audit} ·
    /infrastructure/{deployments,containers,resources,ranking} ·
    /system/{appearance,maintenance,settings,docs} · /search
  Legacy paths kept reachable and redirected, never deleted:
    /users · /teams · /submissions · /submissions/lanes · /admins · /groups · /audit ·
    /deployments · /containers · /resources · /ranking · /appearance · /maintenance ·
    /settings · /docs · /permissions (+ ?tab=admins|groups)
  Denied legacy target: concealed with notFound(); a permitted sibling in the SAME group is
  the deterministic fallback (Administration stays Admins → Groups → Audit).
  Labels: descriptor labelKey → navigation.<routeId>.label, resolved per locale from
    dictionaries/en.json and dictionaries/th.json. No surface authors a label itself.
Siblings ✅ (groups + module rail) · Back: record landings declare parentId and the
  `breadcrumbs` surface ✅ · Home: `home` descriptor, always visible ✅

[py] Python admin — nav hand-written in base.html; two DIFFERENT menus by context
  contest none → Overview /, Resource usage, Contests(+/add), Tasks(+/add),
                 Users(+/add), Teams(+/add)                              base.html:90-218
  contest set  → Overview(contest), Resource usage, General, Ranking, Submissions,
                 User tests?, Users, Tasks, Announcements, Questions    base.html:221-234
  Admins: reached ONLY through "Hello, <name>" greeting link (base.html:71)
  Back: h1.parent → url() = Overview ROOT, not the Contests parent (base.html:77-78) ✗
  Siblings: on a contest page the global Tasks/Users lists are unreachable ✗
  Home ✅ (base.html:77,90)
```

## 3a. Level & structure violations

| # | Surface | Violation | Evidence | Proposed general mechanism |
|---|---|---|---|---|
| 1 | ~~panel~~ | **RESOLVED** — no in-app Back | record landings declare `parentId`; the `breadcrumbs` surface is in every page/record/tab descriptor | `ROUTE_REGISTRY` owns the parent edge |
| 2 | ~~panel~~ | **RESOLVED** — `/search` was unreachable | `system.search` declares `palette`, `search`, `shortcuts`; palette-data + shortcut-chord + the search page all resolve it | one manifest, per-surface filter |
| 3 | ~~panel~~ | **RESOLVED** — palette ⊂ sidebar | `visibleRoutes(effective, surface)` is the only gate; Groups/Audit/Appearance are palette-eligible like every other page | one list + per-surface filter |
| 4 | ~~panel~~ | **RESOLVED** — third divergent list, "Active Contest" vs "Deployments" | one `labelKey` per descriptor, resolved from `en.json`/`th.json`; the duplicate `useShortcuts` list is gone | single registry; label authored once |
| 5 | cms | **Worker promoted to top-level while peers admin/contest are buried** in the Stacks menu | route.rs:8 + tui/mod.rs:77 vs menus.rs:52-86 | catalog `group` field drives route set + menu nesting |
| 6 | cms | the verb table moved to Rust (`backend/crates/cms-cli/usage.txt`, printed by `cms-help`) and `./cms help` execs it; only lifecycle `usage()` is still shell text | `verify/control-plane/answers.sh check` compares the Rust answer to the captured shell one | the remaining verbs of R.7.4 |
| 7 | cms | `./cms expose` advertised (cms:60) but **linked-but-broken** | Expose→`__domain.sh`, ARGS_NONE (table_fleet.rs:91-98); no verb → usage + exit 1 (__domain.sh:827) | registry entry must carry its verb/args or be absent |
| 8 | py | `/admins` is an action (a name), not a sibling section | base.html:71 | section list generated from route metadata |
| 9 | py | On contest pages the server-level siblings (global Tasks/Users lists) vanish | base.html:219-235 has no `url("tasks")`/`url("users")` | render both levels from one registry with `scope` |
| 10 | py | "Back" jumps to root Overview, skipping the Contests parent | base.html:77-78 | registry `parent`; one back-links macro |

## 3b. Hardcoded — independent sources per fact

| Fact | Worst offenders (file:line) | Sources | Proposed mechanism |
|---|---|---|---|
| Container / service names | Makefile:151-152 · cms:298 (+ cms:303-306 probes) · `__smoke-test.sh`:424-427,448,458,465,487 · `__update-server.sh`:127,130,133 · `__restore.sh`:120-134 · docker-compose.yml (the only compose file — the per-stack `.core`/`.admin`/`.contest`/`.worker` files were removed) · config/prometheus/prometheus.yml:47 · `__nginx-proxy-render.sh`:46,80,121 · `__config_sync.sh`:410 | **≥12 files** | `stacks.toml`: `stack → {profile, services[], ports{}}`; all scripts resolve via one `__lib/stacks.sh` reader |
| Stack names core/admin/contest/proxy/worker/monitor | docker.rs:4,7 · Makefile (stack targets) · cms:42,56 · compose `--profile` | **≥5** | same `stacks.toml` |
| Health-check target list | cms:298 vs `__smoke-test.sh`:458,465 | 2 lists + compose | derive from `stacks.toml` |
| Ports 8888/8889/8890/8891 | `__render_expose.sh` (the `*_PORT_EXTERNAL` / `*_BIND_IP` table) · `__smoke-test.sh`:475-480 · compose port maps · `__nginx-proxy-render.sh`:46,80,121 | **≥4** | one `ports.toml` consumed by all |
| Role literal `'Superadmin'` | handlers/admin.py:42,188-194 | ≥2 | permission registry constant |

## 3c. Non-templated (hand-written where a table should generate)

| Repetition | Count | Evidence | Proposed mechanism |
|---|---|---|---|
| Panel nav for ONE route set | **1 source** (`ROUTE_REGISTRY`, 43 descriptors) + 8 per-surface filters | `src/lib/navigation/registry*.ts` · `visibleRoutes(effective, surface)` | **DONE** — every surface is a filtered view; labels come from `labelKey` → dictionaries |
| TUI page wiring per page | **5 places/page** (route enum · render fn · pages/mod.rs match · key arm · drawer/refresh arm) | route.rs:4-15 · pages/mod.rs:16-28 · tui/mod.rs:64-101 · state.rs:52-63,111-139 | `PAGES: &[PageDef{route,key,label,render}]` iterated for keys+mounts |
| TUI menu labels duplicate catalog `about` | 8 menus, ~60 literals | menus.rs:147-272 vs catalog/table.rs:9-190 | render menus from `catalog()` grouped by `CommandSpec.group` |
| Compose service definitions | 9 services × 4 files | docker-compose.yml ↔ .core/.admin/.contest/.worker.yml | `extends`/`include` |
| py nav hand-written per context | 2 menus, 16 links | base.html:88-241 | generate from HANDLERS metadata (label,group,scope) |

## 4. Missing / unreachable inventory

**Implemented but unreachable**
- ~~panel `/search` — page exists, zero nav references.~~ **RESOLVED**: `system.search` is
  enabled and declares `palette` + `search` + `shortcuts`; it is deliberately absent from
  `sidebar`, `mobile-primary`, and `mobile-more`.
- ~~panel `Groups`, `Audit`, `Appearance` — sidebar-only, missing from palette and `g`-chord.~~
  **RESOLVED**: all three are ordinary group pages on every declared surface.
- ~~panel `Documentation` and the Admin/Group/Audit/Ranking/Appearance/Maintenance chord gaps.~~
  **RESOLVED**: `shortcut-chord.ts` builds its key map from `visibleRoutes(·, 'shortcuts')`.
- panel `users` has **no** detail route while contests/tasks/teams do (`unverified` whether modal-only).
  — **RESOLVED for this epic**: `/people/users/[id]` exists with profile / teams / history tabs.
- py `/admins` — reachable only via the greeting name (base.html:71).
- `./cms expose` — reachable but **broken**: binds to `__domain.sh` with no verb → usage + exit 1.
- `./cms help` — Rust now (`backend/crates/cms-cli`); only the lifecycle `usage()` text is still shell.

**Expected but not implemented**
- py: **no Groups / Permissions / Overrides CRUD** — CONFIRMED, no such routes in HANDLERS. Models + assignment exist; Groups appear only as a read-only column (admins.html:16,31,48-49). No groups.html.
- py: no worker / monitoring / backup / domain / appearance / audit UI.
- panel: no worker page, no monitoring page, no domain/TLS/funnel page, no stack stop/clean/pull action.
- `./cms expose` access-mode wizard (no `expose` verb in any script).

## 5. Command surface matrix (owner-suspect items)

| Command | [cms CLI] | [cms TUI] | [panel] | [py] |
|---|---|---|---|---|
| `stop` / `clean` / `pull` | ✅ cli/commands.rs:48-50 | ✅ Stacks menu (menus.rs:88-138) | ✗ | ✗ |
| `status` | ✅ table.rs:91-99 | ✅ System▸Live Status | ✅ /resources | ✅ base.html:91 |
| `monitor` | ✅ table.rs:100-108 | ✅ System▸Monitor UI | ✗ | ✗ |
| `contest create` | ✅ cli/mod.rs:211-215 | ✅ System▸Create Contest | ✅ palette | ✅ base.html:124-130 |
| `worker …` | ✅ cli/mod.rs:189-198 | ✅ Worker page (menus.rs:156) | ✗ | ✗ |
| `expose` | ✅ but broken | ✅ but broken | ✗ | ✗ |

## 6. Answer to the level-inversion question

**"Can you reach worker from a page where contest/admin siblings are not reachable?"**

- `[cms]` CLI **YES.** `./cms worker …` is a top-level subcommand (cli/mod.rs:189-198) while `admin` is *not* (only `deploy admin` cli/mod.rs:134-140 and `admin-create` :164). Worker is reachable where the admin sibling is not.
- `[cms]` TUI **YES.** `Worker` is a top-level route (route.rs:8, key `4`) reachable from every page, while `Admin`/`Contest` exist only as entries inside the Stacks menu (menus.rs:52-86). **The owner's suspicion is confirmed.**
- `[panel]` **NO — inverse.** No worker route exists at all, while Contests and Admins *are* siblings. The defect is absence, not level.
- `[py]` **NO — inverse.** No worker concept; Contests is a section and Admins is an action.

## 7. Corrections to the original brief

- The health-check list is `cms:298`, not `cms:281`.
- `__smoke-test.sh` service lists are at :458, :465, :487 (the brief's :477/:484 are port defaults).
- `Makefile:151-152` confirmed exactly as described.
