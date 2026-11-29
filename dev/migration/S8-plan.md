# S-8 plan — admin web server (plan only, 2026-11-29)

Lane `.worktrees/rust-S8-admin-web`, branch `feat/rust-S8-admin-web`, base
`feat/rust-trunk-reconcile` @ `8abfd0e6e041fdd60925cc5491ba22b8c70642a3` (HEAD
at the moment this file was written; `git log -1 --format=%H` output above).
This document is a decision input, not a choice: no runtime file, compose file,
manifest, dependency, panel file or production action is part of this commit.
Every claim is labelled **F** (fact, command or `path:line` in hand), **I**
(inference from cited facts) or **U** (unknown, with the measurement that
settles it).

## Context card

| Field | Content |
|---|---|
| Question | What exactly must the S-8 admin-web slice replace, what already owns each concern, which HTTP/template candidates survive the hard requirements, and what is the first build step after the operator decides the stack? |
| Scope | Read-only across the repo; edits limited to this file, `coordination/BOARD.md` (S8 claim) and a short S-8 opening/link in `dev/migration/PLAN.md`. Six-surface universe, by system role: runtime · build/packaging · interfaces · callers · data · tests/gates. |
| Current state | **F** clean tree on the base SHA; `find src/cms/server/admin -name '*.py' -not -path '*/__pycache__/*' -type f \| wc -l` → **23**, `… -exec cat {} + \| wc -l` → **5,452**; `grep -cE '^[[:space:]]*\(r"'` on `handlers/__init__.py` → **76** routes; `grep -rhE '^    def (get\|post\|delete)\(' handlers/*.py \| wc -l` → **96** methods (41 GET, 44 POST, 11 DELETE). S-3 is done (`PLAN.md:157`); S-9e0 and S-9e1 are done (`PLAN.md:2177-2185`, `PLAN.md:3110-3124`). |
| Constraints | Binding rules: `dev/agent-protocol.md` §1 (verbatim in `AGENTS.md:33-94`) — Selection needs ≥3 primary-source candidates, no straw man, one question per topic; Tier C covers a new dependency, service or port, a new public surface and a landing-branch change. Decision A (`PLAN.md:219`) keeps the panel UI and deletes the Python admin; the panel is **not** edited by this slice. No gate is claimed in this step: a gate counts only after it has been seen to fail on dead input. |
| Unknowns | U1 stack choice (settled by an operator decision on one topic); U2 whether any classic template must be served after cutover (settled by a route-by-route deletion list + S-1 AWS capture after deletion); U3 exact upload body limit (settled by `curl` with an oversized multipart form against the live admin port and reading the resulting status); U4 Rust session-signature byte format must match Tornado's (settled by the S-1 harness feeding a Python-signed cookie to the Rust process); U5 performance row P-10 (settled by a load harness on one route mix, `PERFORMANCE-BASELINE.md:36`). |
| Next action | Parent asks the operator **one topic at a time**: HTTP stack first, template engine second (only if U2 says a template survives). First build step `S-8c` starts only after the HTTP answer. |

## 0. Method and count ledger

Universe is scoped by role, not by directory name: a file under `src/cms/server/admin`
can be a runtime service, an interface, a caller or a test gate depending on what
it does. The six surfaces below are counted from commands run in this lane at the
base SHA; commands with their outputs are quoted inline so the numbers can be
reproduced. Counts are never estimated.

| Ledger | Surface | Count | Command / evidence |
|---|---|---:|---|
| L-01 | runtime Python admin modules | 23 | `find src/cms/server/admin -name '*.py' -not -path '*/__pycache__/*' -type f \| wc -l` |
| L-02 | runtime Python admin lines | 5,452 | `find … -exec cat {} + \| wc -l` |
| L-03 | handler modules / route table modules | 17 / 1 | `find src/cms/server/admin/handlers -name '*.py' \| wc -l` → 17 |
| L-04 | routes | 76 | `grep -cE '^[[:space:]]*\(r"'` on `handlers/__init__.py`; arithmetic in §2.1 |
| L-05 | handler methods (4-space `def`) | 96 | `grep -rhE '^    def (get\|post\|delete)\(' …` → 41 + 44 + 11 |
| L-06 | mutating handlers | 55 | `grep -rnE '^    def (post\|delete)\(' … \| wc -l`; also `API-SURFACE.md:32` |
| L-07 | `@require_permission` uses | 96 | `grep -rn '@require_permission' src/cms/server/admin/handlers/ \| wc -l`; also `API-SURFACE.md:33` |
| L-08 | templates / lines | 60 / 4,854 | `find … -path '*templates*' -type f \| wc -l`, `… -exec cat {} + \| wc -l`; 59 `.html` + 1 `.txt` by extension |
| L-09 | static files / lines | 10 / 1,885 | same commands on `*static*`; list in §1.2 |
| L-10 | server tree | 60 files / 13,420 lines | `find src/cms/server -name '*.py' …`; 23 admin + 13 top-level + 24 contest = 60 files, 5,452 + 2,311 + 5,657 = 13,420 lines |
| L-11 | entrypoint | 51 lines | `wc -l src/scripts/cmsAdminWebServer`; `main()` at `:36-43` |
| L-12 | compose service | lines 583-625 | `grep -n -A 25 -B 3 'admin-web-server' docker-compose.yml`; command at `:614` |
| L-13 | S-1 request list | 17 requests / 12 surfaces | `python3 -c 'import json …'` on `scripts/parity/requests.json`; `PLAN.md:155` |
| L-14 | S-1 unit tests | 20 | `grep -c 'def test_' tests/test_render_parity.py`; `PLAN.md:250` |
| L-15 | S-1 engine | 409 + 151 + 412 lines | `wc -l scripts/parity/{parity.py,requests.json}`; `scripts/__check_render_parity.sh` |
| L-16 | S-9 top-level modules | 13 / 2,311 lines | `find src/cms/server -maxdepth 1 -name '*.py' -print0 \| sort -z \| xargs -0 wc -l` |
| L-17 | panel actions / DB writes / collapsed routes | 239 / 132 / 62 | `API-SURFACE.md:27,30,261-264`; `PLAN.md:1486-1494` |
| L-18 | Rust workspace | 12 crates; `cms-db` 110 files/15,867 lines; `cms-security` 11 files/1,813 lines | `find backend -maxdepth 2 -name Cargo.toml`; `find backend/cms-db/src -name '*.rs' …` |
| L-19 | direct panel→admin HTTP calls | 1 endpoint, 2 lines | `grep -rnE 'cms-admin-web-server\|/rpc/' admin-panel/src` → `evaluation-lanes-board.ts:15,86` |

## 1. Measured current state

### 1.1 Every Python module in `src/cms/server/admin` (F)

Per-file line counts come from one `find … -print0 | sort -z | xargs -0 wc -l`
run; the sum is L-02. Role is assigned by what the file does, not its folder.

| Path | Lines | Role | Reads/writes it owns (`path:line`) |
|---|---:|---|---|
| `src/cms/server/admin/__init__.py` | 22 | interfaces | package root; `server.py:41` imports the handlers from the sibling package |
| `src/cms/server/admin/authentication.py` | 185 | runtime/auth | `COOKIE = "awslogin"` `:46`; signed decode `:119-131`; `create_signed_value` `:147-151`; `set_cookie` with shared flags `:152-157`; shape/age checks `:163-185` |
| `src/cms/server/admin/formatting.py` | 44 | interfaces | `format_dataset_attrs(dataset)` `:24-44`, registered as a Jinja filter at `jinja2_toolbox.py:58` |
| `src/cms/server/admin/handlers/__init__.py` | 234 | interfaces | imports the handler classes `:22-108`; `HANDLERS` route table `:111-231` (76 rows) |
| `src/cms/server/admin/handlers/admin.py` | 172 | callers/data | `AddAdminHandler.post` `:81`, `AdminHandler.post` `:146`, `.delete` `:254` |
| `src/cms/server/admin/handlers/admin_security.py` | 211 | auth/data | 12 helper functions, no routes: `require_current_user` `:37`, `deny_superset` `:145`, `caller_outranks_target` `:155`, `would_remove_last_superadmin` `:188` |
| `src/cms/server/admin/handlers/base.py` | 909 | runtime/interfaces | `require_permission` `:324-382`; effective perms `:202-306`; `render` `:517-520`; `render_params` `:522-555`; `write_error` `:557-573`; `FileFromDigestHandler.get` `:859-865`; `SimpleHandler` `:873-890` |
| `src/cms/server/admin/handlers/contestannouncement.py` | 83 | callers/data | `AddAnnouncementHandler.post` `:48`, `AnnouncementHandler.delete` `:71` |
| `src/cms/server/admin/handlers/contest.py` | 237 | callers/data | `AddContestHandler.post` `:51`, `ContestHandler.post` `:83`, `RemoveContestHandler.delete` `:229`, GET readers `:165,175,197` |
| `src/cms/server/admin/handlers/contestquestion.py` | 198 | callers/data | `QuestionReplyHandler.post` `:118`, `QuestionClaimHandler.post` `:176` |
| `src/cms/server/admin/handlers/contestranking.py` | 151 | callers/data | `RankingHandler.get` (ranking pages) |
| `src/cms/server/admin/handlers/contestsubmission.py` | 64 | callers/data | two GET list handlers (submissions, user tests) |
| `src/cms/server/admin/handlers/contesttask.py` | 208 | callers/data | `ContestTasksHandler.post` `:69`, `AddContestTaskHandler.post` `:174` |
| `src/cms/server/admin/handlers/contestuser.py` | 293 | callers/data | `ContestUsersHandler.post` `:70`, `RemoveParticipationHandler.delete` `:124`, `AddContestUserHandler.post` `:148`, `ParticipationHandler.post` `:206`, `MessageHandler.post` |
| `src/cms/server/admin/handlers/dataset.py` | 632 | callers/data | 20 methods: `CloneDatasetHandler.post` `:114`, `RenameDatasetHandler.post` `:194`, `DeleteDatasetHandler.delete` `:236`, `ActivateDatasetHandler.post` `:279`, `ToggleAutojudgeDatasetHandler.post` `:326`, `AddManagerHandler.post` `:360`, `DeleteManagerHandler.delete` `:400`, `AddTestcaseHandler.post` `:432`, `AddTestcasesHandler.post` `:504`, `DeleteTestcaseHandler.delete` `:556`, `DownloadTestcasesHandler.get` `:587` |
| `src/cms/server/admin/handlers/main.py` | 233 | runtime/auth | `LoginHandler.get/post` `:50,59`; captcha before password `:86`; failure `:101,117`; success `:125-127`; `LogoutHandler.post` `:134-136`; `ResourcesHandler.get` `:141`; `NotificationsHandler.get` `:177`; `MarkdownRenderHandler.post` `:212`; `CreditsHandler.get` `:228` |
| `src/cms/server/admin/handlers/submission.py` | 218 | callers/data | `SubmissionCommentHandler.post` `:177`, `SubmissionOfficialStatusHandler.post` `:201`; file/diff downloads |
| `src/cms/server/admin/handlers/task.py` | 530 | callers/data | `AddTaskHandler.post` `:53`, `TaskHandler.post` `:126`, `AddStatementHandler.post` `:241`, `StatementHandler.delete` `:300`, `AddAttachmentHandler.post` `:329`, `AttachmentHandler.delete` `:372`, `RemoveTaskHandler.delete` `:504` |
| `src/cms/server/admin/handlers/user.py` | 402 | callers/data | `UserHandler.post` `:57`, `RemoveUserHandler.delete` `:159`, `RemoveTeamHandler.delete` `:189`, `TeamHandler.post` `:226`, `AddTeamHandler.post` `:258`, `AddUserHandler.post` `:291`, `AddParticipationHandler.post` `:332`, `EditParticipationHandler.post` `:369` |
| `src/cms/server/admin/handlers/usertest.py` | 67 | callers/data | `UserTestHandler.post` and `UserTestFileHandler.get` |
| `src/cms/server/admin/jinja2_toolbox.py` | 68 | interfaces | globals `:48-54`, filter `:57-58`; overlay loader `:61-64` |
| `src/cms/server/admin/rpc_authorization.py` | 85 | auth | 5 authenticated RPCs `:28-34`, 4 all-access RPCs `:40-45`; checker `:48-85`; dead `enable_worker`/`disable_worker` removed by S-8a (`PLAN.md:1476-1478`) |
| `src/cms/server/admin/server.py` | 206 | runtime/interfaces | `AdminWebServer.__init__` `:54-96` (xsrf `:65`, RPC auth `:63-64`, auth middleware `:62`, proxies `:60-61`); `is_rpc_authorized` `:98-100`; `submissions_status` `:113-206` |

**Aggregate:** 23 files, 5,452 lines (L-01/L-02); roles: runtime 4 (`server.py`,
`__init__.py`, `authentication.py`, `handlers/main.py`), auth 2
(`rpc_authorization.py`, `handlers/admin_security.py`), interfaces 5, callers/data
12. The role split is an **I** from the cited functions; it is not a new count of
files.

### 1.2 Templates, static assets, entrypoint, compose (F)

| Surface | Measured | Evidence |
|---|---|---|
| Templates | 60 files / 4,854 lines; 59 `.html` + 1 `.txt` | `find src/cms/server/admin/templates -type f \| wc -l`; extension tally; includes `templates/fragments/`, `templates/macro/` |
| Static | 10 files / 1,885 lines | `aws_style.css`, `aws_utils.js`, `web_rpc.js`, `prism.{css,js}`, `reset.css`, and 4 files under `static/jq/` (full list from `find src/cms/server/admin/static -type f | sort`) |
| Server-wide static | two mounts | `server.py:56-57` names `("cms.server", "static")` and `("cms.server.admin", "static")`; mounted under `/static` at `src/cms/io/web_service.py:74-78` |
| Entrypoint | `src/scripts/cmsAdminWebServer`, 51 lines | gevent monkey patch `:22-23`; `main()` `:36-43`; `test_db_connection()` `:40`; `default_argument_parser(..., AdminWebServer)` `:41-42` |
| Compose service | `docker-compose.yml:583-625` | image `:589`, container `cms-admin-web-server` `:590`, profile `admin` `:592-593`, `ADMIN_LISTEN_PORT` `:601`, `COOKIE_SECURE` `:602`, `FORWARDED_TRUST_MARKER` `:603`, `ADMIN_SECURITY_DATABASE_URL` `:605`, port bind `127.0.0.1:${ADMIN_PORT_EXTERNAL:-8889}:${ADMIN_LISTEN_PORT:-8889}` `:613`, `command: ["cmsAdminWebServer"]` `:614`, healthcheck `:616-625` |
| Other config surfaces | `config.toml.example:175`, `config/cms.sample.toml:25,122`, `config/cms.conf.sample:32`, `config/funnel-mirror.nginx.conf.template:26`, `scripts/__domain_routes.sh:64,72`, `scripts/__render_expose.sh:56` | `ADMIN_CLASSIC_UPSTREAM` and the `AdminWebServer` service coordinate keep the same container name and port; S-8 must not change the public bind or add a port (Tier C) |

### 1.3 Callers — exact files, lines and endpoints (F)

| Caller | File:line | Endpoint / effect | What S-8 must preserve |
|---|---|---|---|
| Panel server action → admin container RPC | `admin-panel/src/app/actions/evaluation-lanes-board.ts:15` (constant), `:86` (`fetch`) | `POST http://cms-admin-web-server:25000/rpc/EvaluationService/0/queue_status`, JSON body `{}`, `Content-Type: application/json`, 5 s abort `:16,84`, `cache: 'no-store'` `:91` | **The one live panel→admin HTTP call.** Failure must still fall back to DB counts (`:49,97-100`). The comment at `:81-82` says the admin web server proxies `/rpc/<service>/<shard>/<method>` with the JSON body as kwargs. Panel is not edited. |
| Panel operational references | `admin-panel/src/lib/compose-command.ts:63`, `admin-panel/src/components/settings/envConfigSections.ts:56`, `admin-panel/tests/worker-launch.test.ts:19`, `admin-panel/tests/compose-command.test.ts:19` | service name `admin-web-server`, env key `ADMIN_LISTEN_PORT` — no HTTP call | Container name and env keys stay stable. |
| Domain/nginx upstream | `config/funnel-mirror.nginx.conf.template:26`, `config.toml.example:175`, `scripts/__domain_routes.sh:64` | `server cms-admin-web-server:${ADMIN_LISTEN_PORT}` / `ADMIN_CLASSIC_UPSTREAM` | Same loopback upstream and port. |
| Smoke/status tooling | `scripts/__smoke-test.sh:296,428,533`, `scripts/__status.sh:54`, `scripts/__db_use.sh:95` | probes `127.0.0.1:${ADMIN_PORT_EXTERNAL:-8889}`, checks `cms-admin-web-server` | Health endpoint and process name must keep answering; process name is a container name, not necessarily a binary name. |
| Cross-service RPC client | `src/cmscontrib/PrometheusExporter.py:103` calls `AdminWebServer.submissions_status(None)`; `config/cms.sample.toml:25` lists the coordinate; Rust owner `backend/cms-api/src/status.rs:34`, allowlist `backend/cms-api/src/allowlist.rs:56` | RPC `AdminWebServer/0/submissions_status` | Already owned in Rust (`PLAN.md:452`, merged `d69cc587`); the new process must expose the same method or the exporter loses its gauge. |
| S-1 oracle AWS captures | `scripts/parity/requests.json` — 8 `aws` entries (list in §1.4) | `GET /login`, `POST /login`, `GET /`, `/contests`, `/contest/1/overview`, `/contest/1/submissions`, `/tasks`, `GET /users/add` | Exact status, headers, cookie names and normalised bodies; this is the parity proof for anything the Rust process still renders. |

**I:** under Decision A the panel's 239 server actions (`API-SURFACE.md:27`) do
not currently call the Python admin; `API-SURFACE.md:28` measured only two
`fetch(` calls in actions, both outbound, and one of them is the RPC above.
The other 62 collapsed DB writes (`API-SURFACE.md:264`) move behind a Rust API
in later steps; they are not additional HTTP callers today.

### 1.4 The S-1 oracle and how S-8 extends it (F + I)

`scripts/__check_render_parity.sh` (412 lines) extracts `src/` from a git ref
with `git archive` (`:160-172`), starts a tmpfs Postgres 15 `:182-216`, applies
`cmsInitDB` + Prisma migrations `:266-304`, seeds `:306-309`, snapshots with
`CREATE DATABASE … TEMPLATE` `:314-325`, then boots **both stacks sequentially**
on one port pair `:248-256,336-338,363-381` and diffs `:402-412`. Exit codes:
0 equal, 1 difference, 2 harness failure, 3 bad expectation (`:33-35`).

| Oracle surface | Count | Evidence |
|---|---:|---|
| Requests | 17 | `scripts/parity/requests.json` parsed with `json.load` |
| Surfaces | 12 | `contest-landing` 2, `permission-denied` 2, `login` 4, `task-list` 1, `task-description` 1, `submission-list` 1, `credits` 1, `admin-home` 1, `admin-contests` 1, `admin-contest` 1, `admin-submissions` 1, `admin-task-list` 1 |
| Stacks | `cws` 9 / `aws` 8 | same parse; `aws` ids `aws.login.form`, `aws.login`, `aws.home`, `aws.contests`, `aws.contest.overview`, `aws.contest.submissions`, `aws.tasks`, `aws.users.add.denied` |
| Normalisers | 5 | `parity.py:68-105`: xsrf token, xsrf cookie, session cookie, epoch clock, datetime — each with its observation |
| Compared headers | 4 | `parity.py:51-56`: content-type, location, content-language, cache-control |
| Poison strings | 2 | `parity.py:60-63`: Python traceback, `Internal Server Error` |
| Unit tests | 20 | `tests/test_render_parity.py`; negative controls at `:164-204`, surface-coverage guards `:225-267` |
| Recorded result | diff 0, falsified both ways | `PLAN.md:155,250`: planted change → exit 1 / `diff=1`, restored → exit 0 / `diff=0` |

**How to extend (I, exact anchors):** (1) add `aws` entries after
`requests.json`'s existing eight, keeping the `login` entry first for each stack
(`parity.py:234-247` derives the `_xsrf` token from the login GET and keeps a
cookie jar per stack); (2) add any new surface id to
`SURFACES_THE_BRIEF_NAMES` in `tests/test_render_parity.py:44-50`, otherwise the
guard at `:231-234` will not watch it; (3) add a normaliser to `parity.py:68-105`
**only** with a printed observation of a per-run value, and add a test under
`PerRunValuesAreNormalised` `:138-162`; (4) change the candidate launch path at
`scripts/__check_render_parity.sh:336-338` so `AdminWebServer` is the Rust binary
while the baseline from `git archive` still runs Python `:160-172`, and leave the
request list byte-identical so a dropped AWS response is a diff (negative
control `tests/test_render_parity.py:187-197`). A script that a gate runs is
permanent: it lives in `scripts/`, carries its test and its negative control,
and is reviewed like code (`dev/agent-protocol.md:64-65`).

### 1.5 Rust owners already present (F)

| Concern | Owner at this SHA | Evidence |
|---|---|---|
| RPC wire format + service client | `cms-proto`, `cms-svc` | `backend/cms-proto/src/codec.rs:3`, `backend/cms-svc/src/lib.rs:3` (quoted in `PLAN.md:54-56`) |
| Sessions / actor stamping / DB access | `cms-db` | 110 `.rs` files / 15,867 lines; `backend/cms-db/src/lib.rs:105-212` re-exports `admin`, `auth`, `session`, `task`, `submission`, `writes`, `security_block`, `filecache`, `large_object`, `permission` |
| Password forms / bcrypt | `cms-db/src/auth.rs` | `PasswordForm::parse` `:147`, `verify` `:189`, `BcryptPassword::matches` `:118`; **F2** (`PLAN.md:231`) — `PlaintextPassword::matches` at `:76` must not be used on a login path |
| Permissions / RPC allowlists | `cms-api` | `allowlist.rs:28-110`, `policy.rs:42-50`, `read.rs:35-54`; S-8a merged `dbff4afb` (`PLAN.md:453`) |
| Submission status counts | `cms-api/src/status.rs:34` + `status/counts.rs` | S-8b merged `d69cc587` (`PLAN.md:452`) |
| Login counters, refusals, loopback rule | `cms-security` | 11 `.rs` files / 1,813 lines; `counters.rs:14-107`, `refusal.rs:29-128`, `policy.rs:21-86`, Redis backend `storage/redis.rs:21-164`; S-9e0 (`PLAN.md:2177-2261`) |
| Lockout ledger + exemptions | `cms-db/src/security_block.rs` + replay binary | `PLAN.md:3110-3124` (S9e1 closed at `96e46b5b`); re-exports at `cms-db/src/lib.rs:168` |
| HTTP server pattern (precedent, not a dependency decision) | `ranking-web` (Rust `cms-ranking`) | `ranking-web/Cargo.toml:11,25` pins `axum = "0.8"`, `tower-http = "0.6"` with `fs`; `src/http.rs:88,112` builds a `Router` with `ServeDir`; `src/auth/session.rs:110-146` reads/sets cookies by hand; `src/lib.rs:209` calls `axum::serve` |
| Template precedent | `ranking-web/templates/ranking.html` + `ranking-web/Cargo.toml:28` (`askama = "0.16.1"`) | compiled-in template for the *Rust ranking console*, not the 60 classic templates |

**U2:** no crate under `backend/*/Cargo.toml` declares a template engine or an
HTTP server crate (`grep -rniE 'minijinja|tera|askama|handlebars|liquid|jinja|axum|actix|hyper|warp' backend/*/Cargo.toml` → no backend hits; the hits are
comments about generated HTML). So all HTTP/template dependencies for S-8 are new
to the workspace unless axum/tower-http are reused from the `ranking-web`
manifest — and even then adding them to a backend crate is a manifest change.

### 1.6 S-9 top-level dependencies and what is already Rust (F)

`find src/cms/server -maxdepth 1 -name '*.py' -print0 | sort -z | xargs -0 wc -l`
→ **13 files / 2,311 lines**, matching `PLAN.md:163`'s "S-9 remainder".

| Python module | Lines | Concern | Rust owner now? |
|---|---:|---|---|
| `src/cms/server/captcha.py` | 388 | adaptive captcha decision, provider chain | **No** — policy counters in `cms-security`, provider HTTP not ported |
| `src/cms/server/captcha_provider.py` | 131 | Turnstile/hcaptcha/reCAPTCHA verify URLs and token keys `:33-68,121` | **No** |
| `src/cms/server/captcha_health.py` | 80 | provider health keys `:21-23` | **No** |
| `src/cms/server/login_counters.py` | 349 | counters + failure window | **Yes** — `cms-security/src/counters.rs` (S-9e0) |
| `src/cms/server/login_counter_backend.py` | 282 | Redis/local backend | **Yes** — `cms-security/src/storage/{redis,local}.rs` |
| `src/cms/server/login_exemption.py` | 61 | exemption read `:41-57` | **Yes** — `cms-db/src/security_block.rs` (S9e1) |
| `src/cms/server/login_lockout_ledger.py` | 85 | ledger writes | **Yes** — S9e1 replay/ledger |
| `src/cms/server/login_refusal.py` | 114 | refusal bodies `:37-38,103` | **Yes** — `cms-security/src/refusal.rs:29-128` |
| `src/cms/server/file_middleware.py` | 122 | streamed file download, `X-CMS-File-*` headers `:44-46`, conditional/range `:96-107` | **No** |
| `src/cms/server/credits.py` | 142 | credits file discovery / AGPL-13 offer | **No** in admin; Rust ranking has `/credits` (`PLAN.md:234`) |
| `src/cms/server/jinja2_toolbox.py` | 311 | `StrictUndefined` `:294`, `autoescape=True` `:296`, markdown filter `:142-152` | **No** |
| `src/cms/server/util.py` | 220 | shared web helpers, imports `FileServerMiddleware` `:45` | **No** |
| `src/cms/server/__init__.py` | 26 | package root | n/a |

The Python login path consumes these now: `handlers/main.py:33-37` imports
`login_refusal`, `captcha`, `extract_provider`, `extract_token`,
`login_attempt_context`; `:86` verifies captcha **before** the password;
`:101,117` record failures; `:125` records success. `PLAN.md:174-176` says the
security-bearing modules must land before the servers; S-9e0/S9e1 did the shared
counter and ledger half, not the captcha provider or the web middleware.

## 2. The admin server's HTTP contract

### 2.1 Route table (F)

`handlers/__init__.py:111-231` holds all routes. Group totals below add to the
measured 76; the comment at `:228-230` names the two WSGI-mounted prefixes
`/rpc` and `/static`, which are **not** in `HANDLERS` and are counted separately.

| Route group | Lines | Routes | Handler module |
|---|---:|---:|---|
| top-level (`/`, `/login`, `/logout`, `/resources*`, `/notifications`, `/file/…`, `/render_markdown`, `/credits`) | 112-122 | 11 | `main.py`, `base.py`, `contest.py` |
| contest | 126-131 | 6 | `contest.py` |
| contest users | 135-139 | 5 | `contestuser.py` |
| contest tasks | 143-144 | 2 | `contesttask.py` |
| contest submissions / user tests | 148-149 | 2 | `contestsubmission.py` |
| contest announcements | 153-155 | 3 | `contestannouncement.py`, `base.py` |
| contest questions | 159-162 | 4 | `contestquestion.py` |
| contest ranking | 166-167 | 2 | `contestranking.py` |
| tasks | 171-179 | 9 | `task.py` |
| datasets | 183-194 | 12 | `dataset.py` |
| users / teams | 198-207 | 10 | `user.py` |
| admins | 211-213 | 3 | `admin.py`, `admin_security.py` |
| submissions | 217-221 | 5 | `submission.py` |
| user tests | 225-226 | 2 | `usertest.py` |

11+6+5+2+2+3+4+2+9+12+10+3+5+2 = **76** (L-04). Methods: 41 GET, 44 POST,
11 DELETE = **96** (L-05); the 55 mutating ones are the Python side of
`API-SURFACE.md:32`.

### 2.2 Wire-level behaviour that must hold (F unless marked I)

| Item | Contract | Evidence |
|---|---|---|
| Methods/forms | Handler reads `self.get_argument(...)` for form fields (`base.py:587,613,617,636,660,689,712,756-757`); Tornado's `WSGIApplication` decodes `application/x-www-form-urlencoded` (`web_service.py:71`). XSRF field `_xsrf` is injected into every rendered page (`base.py:534`) and checked by Tornado because `server.py:65` sets `xsrf_cookies=True`. | F |
| Session cookie | `awslogin`, signed with hex-decoded `config.web_server.secret_key` (`server.py:58`, `authentication.py:119-131,147-151`); payload `{"id": int, "timestamp": float}` validated at `:163-185`; `max_age` from config `:155`; re-emitted on **every** response `:135-159`. | F |
| Cookie flags | `Secure` default true from `COOKIE_SECURE` (`cookies.py:42-49`, compose `:602`), `HttpOnly=True`, `SameSite=Lax` (`:51-53`); parity harness normalises only the cookie *value*, not the name set (`parity.py:83-88,336-339`). | F |
| Login | `GET /login` renders with captcha params (`main.py:50-57`) → 200 in oracle (`requests.json` `aws.login.form`); `POST /login` reads `next`, verifies captcha first, then password, records failure/success, sets cookie, redirects (`main.py:59-127`) → 302 in oracle. | F |
| Logout | `POST /logout` clears the middleware cookie and redirects to `self.url()` (`main.py:130-136`); no DB write. Route `handlers/__init__.py:114`. | F |
| Open-redirect control | `next` is split on `/`, stripped, and rebuilt with `self.url(...)` (`main.py:69-77`); final `self.redirect(next_page)` `:127`. **I:** containment depends on `self.url()` and needs a negative control with `next=//evil.example` and `next=https://evil.example`. | I + negative control |
| RPC prefix | `DispatcherMiddleware` mounts `/rpc` (`web_service.py:85-87`); `POST /<service>/<int:shard>/<method>` with `application/json` body and JSON response (`web_rpc.py:41-47,83-84,116-147`); 1 MiB frame cap in the *socket* RPC (`src/cms/io/rpc.py:119`), not in this HTTP path (U3). | F |
| RPC authorization | `rpc_authorization_checker` (`rpc_authorization.py:48-85`) requires an enabled admin `:61-69`, resolves effective permissions `:71`, then checks one of three lists `:28-45`; wired in `server.py:63-64,98-100`. Rust counterpart `cms-api/src/allowlist.rs:28-110` + `policy.rs:42-50`. | F |
| Static | `SharedDataMiddleware` under `/static` with `cache=True, cache_timeout=SECONDS_IN_A_YEAR` and fallback `application/octet-stream` (`web_service.py:74-78`); two source roots (`server.py:56-57`). | F |
| Templates | `BaseHandler.render` streams `template.generate(**params)` in chunks (`base.py:517-520`); params include `xsrf_form_html`, credits, config, groups, contest/task/user/team lists (`base.py:522-555`); environment `StrictUndefined` + `autoescape=True` (`src/cms/server/jinja2_toolbox.py:289-296`), AWS filters/globals (`handlers/…/jinja2_toolbox.py:48-68`). | F |
| File download | `FileFromDigestHandler` requires authentication (`base.py:859-865`), closes the SQL session, calls `fetch(digest, "text/plain", filename)`; `FileServerMiddleware` streams from the file cacher by digest with `Content-Disposition`, ETag and `no-cache, private` (`file_middleware.py:44-107`). Filename is a route parameter from a restricted regex (`handlers/__init__.py:120`), not a filesystem path. | F |
| File upload | Multipart/form-data writes: statements (`task.py:241`), attachments (`:329`), testcases (`dataset.py:432,504`). No explicit byte cap found in these handlers (`grep -rnE 'MAX_.*SIZE\|max.*upload' src/cms/server/admin/handlers/dataset.py` → empty); the only nearby cap is the 1 MiB RPC frame (`src/cms/io/rpc.py:119`). **U3** — measure with an oversized request before porting. | F + U3 |
| Response bodies | HTML from `render`; redirects with relative `Location` (`file_middleware.py:55-56` disables Werkzeug's absolute-Location autocorrection); JSON only from `/rpc`; streamed file bodies with `Accept-Ranges`; error page `error.html` via `write_error` (`base.py:557-573`). | F |

## 3. Coverage map — every Python module and route group → Rust owner

Status vocabulary (F/I labels are on each row): **owned** = Rust code exists and
is named; **planned** = a step in §6 will create it, no Rust owner today;
**delete** = Decision A removes it; **shared** = S-9 crate owns the concern.
Parity evidence names the oracle surface or crate test already measured, not a
future promise.

| Python unit (`path:line`) | Rust owner / replacement | Status | Parity evidence | Gap / risk |
|---|---|---|---|---|
| `src/cms/server/admin/__init__.py:1-22` (package root) | no owner; deleted with the tree | delete (F) | `server.py:41` only import site; no handlers | none |
| `server.py:50-206` (`AdminWebServer`) | new backend binary `cms-admin-web-server` (S-8d/S-8h) | planned (I) | S-1 `aws.*` 8 captures | Port/bind and healthcheck (`compose:601-625`) must stay identical; no public-surface change |
| `server.py:113-206` `submissions_status` | `cms-api/src/status.rs:34`, `status/counts.rs` | owned (F) | S-8b merged `d69cc587` (`PLAN.md:452`); `cms-api/tests/status_live.rs:58-184` | The new process must expose the RPC method for `PrometheusExporter.py:103` |
| `server.py:62-65,98-100` RPC auth wiring | `cms-api/src/allowlist.rs:28-110`, `policy.rs:42-50`, `read.rs:54` | owned (F) | S-8a merged `dbff4afb` (`PLAN.md:453`); `cms-api/tests/tiers.rs:16` | Dead rows `enable_worker`/`disable_worker` are deleted, not ported (`PLAN.md:1476-1478`) |
| `authentication.py:34-185` (`AWSAuthMiddleware`) | new signed-cookie module in the S-8 crate (S-8c); `cms-db/src/auth.rs:147,189` for password form | planned (I) | `parity.py:83-88` normalises cookie value; `ranking-web/src/auth/session.rs:110-146` is a precedent | **U4:** Tornado signed-value byte format must be reproduced; F2 plaintext-password gap (`PLAN.md:231`) must not enter the login path |
| `rpc_authorization.py:28-85` | `cms-api` allowlists and policy | owned (F) | `cms-api/tests/tiers.rs` | 5 authenticated + 4 all-access RPCs must map one-for-one |
| `jinja2_toolbox.py:37-68` (AWS filters) | minijinja environment **if** U2 says a template survives (S-8e) | planned (I) | `src/cms/server/jinja2_toolbox.py:294,296`, `dev/agent-protocol.md:112-122` | Filter/globals parity (`TASK_TYPES`, `SCORE_TYPES`, `LANGUAGES`, markdown) is not measured; Decision A may remove the need |
| `formatting.py:24-44` | pure helper in the same crate or deleted with templates | planned (I) | `jinja2_toolbox.py:58` | One function; no DB access |
| `handlers/__init__.py:111-231` (76 routes) | Rust router table (S-8d) | planned (I) | S-1 AWS ids in §1.3 | Route count must be checked by a script, not a claim (S-8i) |
| `handlers/base.py:324-382` `require_permission` | `cms-api` effective-permission check + Rust middleware | planned (I) | 96 decorators measured (L-07) | Fail-closed on DB error (`base.py:299-305`) must be preserved; `all:all` universes differ (`API-SURFACE.md:59-61`) |
| `handlers/base.py:517-573` render/error | renderer (S-8e) or deletion | planned (I) | S-1 AWS bodies | `config` object injected wholesale (`base.py:534-537`) is a wide surface; striped down only after parity |
| `handlers/base.py:859-865` file-by-digest | streamed download route (S-8f) | planned (I) | `file_middleware.py:44-107` is the byte contract | Range/ETag/no-cache headers; digest regex `:120` |
| `handlers/main.py:46-136` login/logout | Rust login route using `cms-security` + `cms-db` (S-8c) | planned (I) | S-1 `aws.login.form`/`aws.login` | U3/U4; captcha provider still Python (`captcha.py:388`) |
| `handlers/main.py:139-233` resources/notifications/markdown/credits | Rust routes or deletion | planned (I) | `aws.home` reads notifications/credits on render | In-memory notifications (`server.py:77-111`) have no Rust owner yet |
| `handlers/admin.py:81,146,254` + `admin_security.py:37-201` | Rust admin routes + privilege checks (S-8g) | planned (I) | `API-SURFACE.md:115-117` | Highest-risk permission logic: `deny_superset`, `would_remove_last_superadmin` |
| `handlers/contest.py:51,83,229` (6 routes) | Rust contest routes (S-8g) | planned (I) | `aws.contests`, `aws.contest.overview` | Semantics differ between panel and Python (`API-SURFACE.md:60-62`) |
| `handlers/contestuser.py:70,124,148,206` (5 routes) | Rust participation routes (S-8g) | planned (I) | `API-SURFACE.md:96-98` | Message sending has messaging-tier permission (`rpc_authorization.py:76-83`) |
| `handlers/contesttask.py:69,174` (2 routes) | Rust contest-task routes (S-8g) | planned (I) | `API-SURFACE.md:99-100` | Active-dataset coupling |
| `handlers/contestsubmission.py` (2 GET routes) | Rust read routes or deletion | planned (I) | `aws.contest.submissions` | Read-only; collapse with panel reads only after counts re-derived |
| `handlers/contestannouncement.py:48,71` (3 routes) | Rust announcement routes (S-8g) | planned (I) | `API-SURFACE.md:136-138` | Messaging permission tier |
| `handlers/contestquestion.py:118,176` (4 routes) | Rust question routes (S-8g) | planned (I) | `API-SURFACE.md:139` | Messaging permission tier |
| `handlers/contestranking.py` (2 routes) | Rust ranking read or deletion | planned (I) | `aws.contest.overview` links it | Ranking is owned by `cms-proxy` + ranking-web for the board, not for classic pages |
| `handlers/task.py:53,126,241,300,329,372,504` (9 routes) | Rust task routes (S-8g) | planned (I) | `aws.tasks`; `API-SURFACE.md:104-110` | Sibling renumber on delete and statement/attachment uploads (U3) |
| `handlers/dataset.py:114,194,236,279,326,360,400,432,504,556,587` (12 routes) | Rust dataset routes (S-8g) | planned (I) | `API-SURFACE.md:124-134` | `dataset:switch` vs panel `dataset:update`+`task:switch_dataset` divergence (`API-SURFACE.md:70-73`); testcase download/upload |
| `handlers/user.py:57,159,189,226,258,291,332,369` (10 routes) | Rust user/team routes (S-8g) | planned (I) | `API-SURFACE.md:112-122` | Password reveal path; bcrypt-only (`PLAN.md:231`) |
| `handlers/submission.py:177,201` (5 routes) | Rust submission routes (S-8g) | planned (I) | `API-SURFACE.md:87-90` | Recalculate/rejudge has an RPC side effect (`API-SURFACE.md:89,300-307`) |
| `handlers/usertest.py` (2 routes) | Rust user-test routes or deletion | planned (I) | `API-SURFACE.md:32` | File upload/download |
| `src/scripts/cmsAdminWebServer:36-43` (entrypoint) | Rust binary replaces the installed command (S-8h) | planned (I) | compose `:614`, smoke test `:428` | `src/setup.py` entrypoint removal is packaging (later slice), not this step |
| `src/cms/server/captcha.py:388` (S-9 top-level) | captcha decision/port stays after S-8 | shared / planned (I) | S-9e0 covers counters, not provider (`PLAN.md:2258-2259`) | Login cannot be complete without this; decision-gated if a new provider dependency is needed |
| `src/cms/server/login_*.py` (5 modules, 891 lines) | `cms-security` + `cms-db/security_block` | owned (F) | S-9e0 parity hash `1c15b3fc…` (`PLAN.md:2240-2246`), S9e1 closed (`PLAN.md:3124`) | Python modules remain until the server that calls them is deleted |
| `src/cms/server/file_middleware.py:122` | Rust streamed file route (S-8f) | planned (I) | `file_middleware.py:44-107` | No Rust owner today |
| `src/cms/server/credits.py:142` | Rust credits reader | planned (I) | `aws.home` body; `PLAN.md:234` (ranking `/credits`) | AGPL-13 offer must reach every page (`base.py:534-536`) |

**Aggregate coverage counts (F):** the table has **32 rows** — 26 `planned`,
4 `owned`, 1 `shared`, 1 `delete` — and maps all 23 Python admin modules
(`§1.1`: 23 files / 5,452 lines), 76 routes in 14 groups, 96 handler methods,
55 mutating handlers, 10 static files, 60 templates, the 51-line entrypoint and
13 S-9 modules. Rust-owned today: 4 rows (`submissions_status`, RPC allowlist,
login counters, lockout ledger); planned: 26; delete: 1. **I:** no row claims a
Rust route that does not exist; "planned" is a disposition, not evidence of
equivalence.

## 4. Security checklist (evidence first, status second)

| Check | Required behaviour | Evidence | Status |
|---|---|---|---|
| Session cookie flags | `awslogin` = signed value, `Secure` from `COOKIE_SECURE` (default true), `HttpOnly`, `SameSite=Lax`, re-emitted every response | `authentication.py:119-131,147-157`; `cookies.py:42-53`; `docker-compose.yml:602`; `ranking-web/src/auth/session.rs:118-146` precedent | F: contract measured; Rust port planned (U4) |
| CSRF | `xsrf_cookies=True`; `_xsrf` field on every rendered form; harness mints a token from the login GET and rejects a missing one | `server.py:65`; `base.py:534`; `parity.py:70-81,234-245`; negative control `tests/test_render_parity.py:139-149` | F: contract; must be enforced on every state-changing route |
| XSS / autoescape | `StrictUndefined` + `autoescape=True` for all templates; markdown filter returns `markupsafe.Markup` (intentional raw HTML) | `src/cms/server/jinja2_toolbox.py:142-152,289-296`; `parity.py:60-63` refuses traceback bodies | F for the environment; **U:** markdown raw-HTML path needs a sanitizer decision before any Rust renderer is accepted |
| Path traversal | Static files only from two allowlisted roots; digest route matches `[a-f0-9]+` and filename `[a-zA-Z0-9_.-]+`; download looks up by digest, never joins the filename | `server.py:56-57`; `web_service.py:74-78`; `handlers/__init__.py:120`; `file_middleware.py:76-99` | F for Python; Rust negative control: `GET /file/…/..%2f..%2fetc%2fpasswd` must not leave the cacher |
| Open redirects | `next` rebuilt through `self.url()` before redirect; harness diffs `Location` | `main.py:69-77,127`; `parity.py:51-56`; `tests/test_render_parity.py:180-185` | I: needs the explicit `//host` / `https://host` negative control in S-8c |
| Upload limits | No cap found in the admin upload handlers; only the socket RPC has 1 MiB | `dataset.py:432,504`; `task.py:241,329`; `src/cms/io/rpc.py:119`; empty `grep` result in §2.2 | **U3** — measure before porting; do not invent a limit |
| RPC authorization | enabled admin + effective permissions + 9 named methods; all-access set includes kill/toggle/invalidate | `rpc_authorization.py:28-85`; `server.py:63-64,98-100`; `cms-api/src/allowlist.rs:28-110` | F for Python, owned in Rust; a request with no cookie must be refused (negative control) |
| Lockout / exemption use | Captcha checked before password; failures and successes recorded; exemption read fails closed | `main.py:83-125`; `cms-security/src/counters.rs:54-107`; `cms-db/src/security_block.rs` (S9e1) | F for Python and Rust owners; captcha provider itself still Python |
| Permission checks | fail closed on resolution error; `all:all` from DB universe; self-edit bypass is first URL arg == admin id | `base.py:202-306,324-382`; 96 decorators; `API-SURFACE.md:59-74` | F; every Rust route must carry exactly one registry key |
| Advisory status of chosen crates | `cargo deny check advisories` on the current lockfile already exits with findings (`chrono` RUSTSEC-2026-0543, `ctutils` RUSTSEC-2026-0385, rustls RUSTSEC-2026-0346/0347/0348/0349, and more) | command `cd backend && timeout 75 cargo deny check advisories` → `advisories FAILED`; clone of `RustSec/advisory-db` HEAD `3eebb903` (2026-11-28) | F: **named blocker, pre-existing** — do not repair it in S-8 or weaken a gate to make room for a new dependency |

## 5. Candidate matrix — operator decisions, not taken here

Sources used (primary or registry metadata, cited inline): the repository at the
base SHA; crates.io API version metadata fetched 2026-11-29; GitHub repository
metadata fetched the same day; `docs.rs` crate pages and normalized manifests;
the RustSec advisory database cloned to session scratch at HEAD `3eebb903`
(dated 2026-11-28); and exact-version scratch probes under
`$HOME/.hermes/cache/scratch/s8-stack-probes`. The probes use `rustc 1.99.1` and
a copy of this repository's `deny.toml`; their logs are not committed.
Three-source rule: every survivor below is supported by at least (a) a version
source, (b) a documentation/behaviour source, and (c) the repository precedent,
a build/licence probe or the advisory database; disagreements are stated rather
than averaged.

### 5.1 Hard requirements (same for every candidate)

| ID | Hard requirement | Why it is hard |
|---|---|---|
| H1 | Serve the exact contract of §2 on the same loopback port: form-urlencoded POSTs, JSON `/rpc` proxy, signed cookie, `_xsrf`, `/static`, streamed file downloads. | Decision A forbids editing the panel; S-1 diffs bytes and status (`parity.py:301-374`). |
| H2 | Build on the checked toolchain `rustc 1.99.1` (`rustc --version`) and keep every transitive licence inside `deny.toml:30-52` (MIT, Apache-2.0, BSD-2/3, ISC, CC0, 0BSD, Zlib, Unicode-3.0, …). | CI runs cargo-deny; a copyleft dep would break the published image (`deny.toml:27-29`). |
| H3 | No second public port and no production action in this slice. | `docker-compose.yml:613` already binds loopback; a new public surface is Tier C (`dev/agent-protocol.md:30-34`). |
| H4 | A path exists to run one stack Python and one Rust **with the same request list** in `scripts/__check_render_parity.sh`. | Otherwise "parity" is a self-report (`PLAN.md:172-174`). |
| H5 | Any new dependency is requested from the operator, not added here. | Tier C: "a new dependency, service or port" (`dev/agent-protocol.md:32`). |

### 5.2 HTTP stack — field, versions, advisories

| Candidate | Version + source | MSRV / licence | RustSec status (advisory DB `3eebb903`) | Primary behaviour source |
|---|---|---|---|---|
| **axum** | 0.8.9 — `cargo info axum --offline` → `version: 0.8.9`, `license: MIT`, `rust-version: 1.80`; `ranking-web/Cargo.toml:11` pins `"0.8"` | 1.80 / MIT | no direct `crates/axum/` file; dependency `axum-core` has RUSTSEC-2022-0055 patched `>=0.3.0-rc.2` (axum `>=0.5.16` unaffected); `cookie` RUSTSEC-2026-0594 patched `>=0.18.3` affects only private cookies after `fork()`, explicitly **not** axum as normally run | `docs.rs/axum/0.8.9`; `ranking-web/src/http.rs:88,112` and `src/lib.rs:209` prove Router + ServeDir + `axum::serve` in this repo |
| **actix-web** | 4.20.0 — `docs.rs/crate/actix-web/latest`; `docs.rs/crate/actix-web/4.20.0/source/CHANGES.md` | 1.89 (`CHANGES.md`) / MIT OR Apache-2.0 (`actix.rs`) | RUSTSEC-2026-0447 patched `>=4.18.2` (compressed-body memory exhaustion; 4.20.0 is above the fix), RUSTSEC-2018-0019 patched `>0.7.19` | `docs.rs/actix-web/latest/actix_web/`; `docs.rs/actix-web/latest/actix_web/attr.main.html` says it works under `#[tokio::main]` since 4.0 |
| **poem** | 3.1.12 — crates.io API `crates/poem/3.1.12`; `docs.rs/crate/poem/latest/source/README.md` | 1.85 / MIT OR Apache-2.0 (crates.io API) | no `crates/poem/` advisory file in the cloned DB | `docs.rs/crate/poem/latest` docs and licence files; exact-version scratch build/licence probe passes |
| **warp** | 0.4.4 — crates.io API `crates/warp/0.4.4`; `docs.rs/crate/warp/latest` | MIT; no declared `rust_version`; exact-version scratch build on rustc 1.99.1 passes | RUSTSEC-2022-0082 patched `>=0.3.3` (Windows path traversal in `warp::filters::fs::dir`; 0.4.4 is above the fix, Linux unaffected by the finding) | `docs.rs/warp/latest/warp/` — Filter composition model; exact-version scratch licence probe passes |
| **rocket** | 0.5.4 — `docs.rs/crate/rocket/latest`; normalized manifest shows `rust-version = "1.89"` | 1.89 / MIT OR Apache-2.0 (`docs.rs/crate/rocket/latest/source/Cargo.toml`) | RUSTSEC-2020-0028 patched `>=0.4.5`, RUSTSEC-2021-0044 patched `>=0.4.7`; both below 0.5.4 | `docs.rs/crate/rocket/latest` — routes, guards, cookies; RUSTSEC-2026-0594 says Rocket 0.5.4 is not affected by the private-cookie nonce issue |

**Dropped HTTP candidates: none.** All five exact versions passed `cargo check`
on `rustc 1.99.1` and `cargo deny check licenses` with this repository's
`deny.toml`; the only warnings were allowed licences not encountered in that
small probe. Warp declares no `rust_version`, so its scratch build is the H2
toolchain evidence; poem's measured MSRV is 1.85. Cutting any candidate to
shorten the table would be the straw man `dev/agent-protocol.md:48-50` forbids.

| Candidate | Repository metadata fetched 2026-11-29 | Stars |
|---|---|---:|
| axum | `tokio-rs/axum`, not archived, pushed 2026-11-28T23:00:25Z | 28,031 |
| actix-web | `actix/actix-web`, not archived, pushed 2026-11-26T16:10:46Z | 25,000 |
| poem | `poem-web/poem`, not archived, pushed 2026-11-27T00:26:15Z | 4,469 |
| warp | `seanmonstar/warp`, not archived, pushed 2026-11-16T18:04:53Z | 10,393 |
| rocket | `rwf2/Rocket`, not archived, pushed 2026-11-21T17:41:49Z | 25,818 |

| Axis (effort and downtime excluded, §1) | axum 0.8.9 | actix-web 4.20.0 | poem 3.1.12 | warp 0.4.4 | rocket 0.5.4 |
|---|---|---|---|---|---|
| Security | body-limit advisory patched in 0.5.16; cookie-fork advisory not applicable to the intended signed-cookie design | 2026-0447 patched; needs compressed-body rejection if that feature is enabled | no advisory in DB; MSRV 1.85 and licence measured; build/licence probe passes | 2022-0082 patched; static-dir traversal finding was Windows-only | old advisories patched; 2026-0594 explicitly not applicable |
| Efficiency + single source + customizability | **already shipped in `ranking-web`**; one Router/ServeDir pattern, manual cookie code already in repo (`session.rs:110-146`); tower-http 0.6.11 (`cargo info`) | mature; own actor/system API, works under tokio but adds a new framework vocabulary | all-in-one framework incl. middleware; new vocabulary; measured MSRV 1.85 | Filter combinators; every middleware composed by hand | guards + macros; new vocabulary and its own cookie jar |
| Final-state code/UI | matches existing Rust ranking precedent; UI untouched under Decision A | UI untouched; more translation code for `/rpc` proxy | UI untouched | UI untouched | UI untouched |
| Future-proofing | owned by tokio-rs, already in workspace's sister crate | active 2026 releases (`actix.rs:Nov 17 2026`) | active 3.1.x | 0.4.x line | active 0.5.x |
| Reversibility | one stanza in `ranking-web`-style manifest; `git revert` restores | adds a new runtime dependency family | adds a new dependency family | adds a new dependency family | adds a new dependency family |

**Recommendation (not a decision):** axum 0.8.9 with `tower-http` 0.6.11
(`fs` feature) — it is the only candidate already shipping from this repository
(`ranking-web/Cargo.toml:11,25`), so it adds no new framework family, and its
cookie/session pattern is already tested in Rust
(`ranking-web/src/auth/session.rs:233-258`). The parent should ask one question
whose field is the five rows above and whose tie-breaking axis is
*single source* (axum) versus *framework maturity* (actix-web), then record the
answer. Template engine is a **separate question**.

### 5.3 Template engine — field and hard requirement

HR6 (only if U2 proves a classic template must still be rendered): render the
60 existing files (`59 .html + 1 .txt`, §1.2) **unchanged**, with
`StrictUndefined` and HTML autoescape (`src/cms/server/jinja2_toolbox.py:294,296`).
A rewrite of 60 templates would put two copies of every template in flight and
cannot be byte-compared by S-1.

| Candidate | Version + source | HR6 verdict | Reason |
|---|---|---|---|
| **minijinja** | 3.1.0 — `docs.rs/crate/minijinja/latest`, `lib.rs/crates/minijinja` (3.1.0, 2026-11-07); RustSec DB has no `crates/minijinja/` file | **survives** — "based on the syntax and behavior of Jinja2" (`docs.rs`), `UndefinedBehavior::Strict` (`docs.rs/minijinja/latest/minijinja/enum.UndefinedBehavior.html`), `set_auto_escape_callback`/`AutoEscape::Html` (`docs.rs/.../struct.Environment.html`, `enum.AutoEscape.html`) | Also the single survivor of this exact selection in `dev/agent-protocol.md:110-122`; Python runs `StrictUndefined`, so strict mode is parity, not change |
| askama | 0.16.1 — `cargo info askama --offline` (MSRV 1.88, MIT OR Apache-2.0); `docs.rs/crate/askama/latest` | dropped | Generates Rust code from templates via `#[derive(Template)]` and a typed context struct (`askama.rs/en/stable/doc/askama`); each of the 60 files would need a context struct, so it fails HR6's no-rewrite rule. Already used by `ranking-web/Cargo.toml:28`, but only for one compiled-in console page. |
| tera | 2.4.0 — `docs.rs/crate/tera/latest` (2026-09-11) | dropped | Its own README says it "intentionally deviates from Jinja2/Django in many ways"; v2 also splits filters into `tera-contrib` (`docs.rs/crate/tera/latest`). Syntax divergence fails HR6. |
| tinytemplate | 1.2.1 — `docs.rs/crate/tinytemplate/latest` | dropped | "for more-complex use cases another template engine may be a better fit"; no Jinja inheritance/StrictUndefined path documented. |
| liquid | 0.26.11 — `cargo info liquid --offline` (MSRV 1.83.0, MIT OR Apache-2.0) | dropped | Liquid is a different template language, not Jinja2; no source found claiming compatibility with the 60 existing files. |

**Survivor count = 1, so §1 forbids a compare table**: the record is one line —
*minijinja 3.1.0 with `UndefinedBehavior::Strict` and forced HTML autoescape,
because Python already runs `StrictUndefined` + `autoescape=True`
(`src/cms/server/jinja2_toolbox.py:294,296`) and the 60 files must render
unchanged; askama/tera/tinytemplate/liquid each need a rewrite or a different
syntax.* **Conditional:** if U2 shows no classic template survives, the correct
engine is **none** and no engine dependency is requested. That condition, not an
engine pick, is what the second operator question must settle.

## 6. Serial step sequence (one step, one commit, in this lane)

Steps are serial inside this epic (AGENTS.md: "one writer per git index"). Each
step names exact files, its gate, its negative control and its commit boundary.
No step edits `admin-panel/**`, compose/Dockerfile/config, `dev/migration/PLAN.md`
S-6g/S-9e1 sections, or another lane. **S-8a and S-8b are not new work**: they are
already landed prerequisites (`PLAN.md:452-453`) and are listed only to show the
sequence's provenance; this planning lane does not re-run them.

| Step | Exact files | Work / done condition | Gate | Negative control | Commit |
|---|---|---|---|---|---|
| S-8a (already landed) | `backend/cms-api/src/{allowlist,policy,read}.rs`, tests | RPC tier allowlists exist | merged `dbff4afb` | recorded in `PLAN.md:453` | none in this lane |
| S-8b (already landed) | `backend/cms-api/src/{status,status/counts}.rs`, `tests/status_live.rs` | `submissions_status` parity | merged `d69cc587` | recorded in `PLAN.md:452` | none in this lane |
| **S-8c — FIRST BUILD STEP, after operator picks HTTP stack** | `backend/Cargo.toml`, `backend/Cargo.lock`, `backend/cms-admin/Cargo.toml` (new crate), `backend/cms-admin/src/{lib.rs,session.rs,config.rs}`, `backend/cms-admin/tests/session.rs` | Reproduce `authentication.py`'s signed `awslogin` cookie, its flags (`cookies.py:42-53`), the `next` redirect path (`main.py:69-77`) and the fail-closed permission check (`base.py:324-382`); no socket opened yet | `cargo fmt --all -- --check`; `cargo clippy -p cms-admin --all-targets -- -D warnings`; `cargo test -p cms-admin -- --test-threads=1`; `cargo deny check licenses` | mutate the cookie signature check to accept any value → session test red; mutate redirect containment so `//evil.example` passes → redirect test red; restore byte-identically | 1 commit; message names the HTTP answer and base `feat/rust-trunk-reconcile @ 8abfd0e6…` |
| S-8d | `backend/cms-admin/src/{router.rs,lib.rs}`, `backend/cms-admin/tests/routes.rs`, `scripts/parity/requests.json` (add ids only), `tests/test_render_parity.py` (surface list) | Build the 76-route shape as typed route constants and assert cardinality; add all 8 AWS ids to the surface guard | crate tests + `python3 -m unittest tests/test_render_parity.py` (20+n OK) | delete one route constant or one AWS surface from the guard → tests red | 1 commit |
| S-8e (only if U2 = keep templates) | `backend/cms-admin/src/render.rs`, `backend/cms-admin/templates/**` (copied byte-for-byte from `src/cms/server/admin/templates`), `backend/cms-admin/tests/render.rs` | minijinja env with `Strict` + forced HTML autoescape; render the 60 files unchanged | S-1 AWS body diff 0 on the 8 captured pages | change one template byte or set undefined behaviour to Lenient → body diff ≥ 1 / exit 1 | 1 commit |
| S-8f | `backend/cms-admin/src/{files.rs,rpc_proxy.rs}`, `backend/cms-admin/tests/files.rs` | Digest-only streamed download with ETag/Range/no-cache (`file_middleware.py:76-107`); `/rpc/<service>/<shard>/<method>` POST proxy with the 9-method allowlist | crate tests + `parity.py diff` for RPC status/headers | request `GET /file/…/..%2fetc%2fpasswd` and an RPC method outside `rpc_authorization.py:28-45` → both refused | 1 commit |
| S-8g | `backend/cms-admin/src/writes/{contest,task,dataset,user,submission,admin,message}.rs`, `backend/cms-admin/tests/writes_*.rs`, `dev/migration/API-SURFACE.md` (status column only) | Port the 55 mutating handlers collapsed to the 62 routes (`API-SURFACE.md:264`); one permission key per route; fail closed | crate tests with scratch DB + `cms-api` tier tests | drop one `ensurePermission` equivalent → that route's authorization test red; restore | one commit per write family (serial), not one giant commit |
| S-8h | `scripts/__check_render_parity.sh` (candidate launch path at `:336-338`), `backend/cms-admin/src/bin/cms-admin-web-server.rs`, `dev/migration/S8-plan.md` (record counts) | Rust binary answers on the same loopback port with the same config; harness runs Python baseline vs Rust candidate with the **unchanged** request list | `CMS_PARITY_IMAGE=… bash scripts/__check_render_parity.sh` → exit 0, `diff=0`, twice | plant a one-line body/status change in the Rust route → exit 1 / `diff=1`; restore byte-identically | 1 commit |
| S-8i | `dev/migration/COVERAGE-REGISTER.md`, `dev/migration/PERSPECTIVES.md`, `dev/migration/PERFORMANCE-BASELINE.md` (P-10 only if measured), `scripts/__check_render_parity.sh` count guard | Re-derive every count in §0 with commands; mark each of the 23 modules proved-equivalent or deleted; add a route-count script only if it carries a test + negative control | register consistency gate + `bash scripts/__gates.sh` | remove one module row → gate red | 1 commit |
| S-8j | `src/cms/server/admin/**`, `src/scripts/cmsAdminWebServer`, `src/setup.py` entrypoint, `dev/migration/PLAN.md` S-8 done line | Delete the Python admin only after S-8h parity is green; compose command is switched in a **separate, operator-gated** step (not this slice) | whole-tree gates + harness baseline-only absence check | leave one handler importing a deleted module → syntax gate red | 1 commit (deletion only; no compose/Dockerfile edit) |

**Commit boundaries:** one logical commit per step above; WIP partials are
allowed inside a step only if folded before handback (`coordination/PROTOCOL.md:42-52`).
The first commit on this branch must name base branch + SHA in its body; this
planning commit does. S-8h is the last step that may claim parity; S-8j is the
first that may delete Python, and only after the parent re-runs the gate.

## 7. Unknowns and named blockers

| ID | Unknown | Measurement that settles it | Blocker? |
|---|---|---|---|
| U1 | Which HTTP stack the operator permits | one decision form naming the five §5.2 rows and the single-source vs maturity axis | **yes — blocks S-8c** |
| U2 | Whether any of the 60 classic templates must survive Decision A | route-by-route deletion list plus an S-1 AWS capture after the deletion step; if all 8 AWS pages are gone from the request list, no engine is needed | **yes — blocks S-8e** |
| U3 | Upload body limit | oversized multipart POST against the live admin port, record status and bytes accepted (`dataset.py:432,504`, `task.py:241,329`) | no; blocks S-8f security proof |
| U4 | Signed-cookie byte format | feed a Python-signed `awslogin` value to the Rust process and require the same session; S-1 cookie-name and body comparison | no; blocks S-8c done condition |
| U5 | HTTP latency/throughput baseline P-10 | 3 warm runs of one route mix on the same host (`PERFORMANCE-BASELINE.md:36,52-56`) | no; a slice that only adds unit tests closes no performance row |
| B1 | `cargo deny check advisories` is already red on the base tree (`chrono` RUSTSEC-2026-0543, `ctutils` RUSTSEC-2026-0385, rustls RUSTSEC-2026-0346-0349, and more) | command in §4; advisory DB HEAD `3eebb903` | **named, pre-existing** — report, do not repair in S-8, do not weaken a gate |
| B2 | A new dependency or a wider port is Tier C | `dev/agent-protocol.md:30-34`; `docker-compose.yml:613` | **yes — the operator's stack answer is the approval** |
| B3 | Captcha provider, file middleware and credits have no Rust owner (§1.6) | `grep` over `backend/*/Cargo.toml` and the module list in §1.6 | yes for a complete login/port; not for a docs-only step |

## 8. Verification of this document (run after the last edit, before commit)

```
cd .worktrees/rust-S8-admin-web
git diff --check
python3 - <<'PY'
import re
text = open('dev/migration/S8-plan.md').read()
s11 = text.split('### 1.1 Every Python module',1)[1].split('**Aggregate:**',1)[0]
assert len(re.findall(r'^\| `src/cms/server/admin/', s11, re.M)) == 23
assert len(re.findall(r'^\| L-\d+ \|', text, re.M)) == 19
sec3 = text.split('## 3. Coverage map',1)[1].split('## 4.',1)[0]
rows = [l for l in sec3.splitlines() if l.startswith('| ') and not l.startswith('|---') and not l.startswith('| Python unit')]
assert len(rows) == 32
assert '11+6+5+2+2+3+4+2+9+12+10+3+5+2 = **76**' in text
print('plan ledger ok: 23 modules, 19 ledger rows, 32 coverage rows, 76 routes')
PY
```

The ledger counts above were computed by the quoted commands before the file
was written; the check re-runs the document's own arithmetic. No Rust tests were
run for this docs-only step.
