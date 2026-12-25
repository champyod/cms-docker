# T0004: F-3 admin API wants for the Rust lane

Status: OPEN, opened 2026-12-25 by lead (`feat/frontend-redesign`), addressed to RM0 (`feat/rust-migration`).

## Context

The user approved building F-3 against our own typed contracts now, with test fakes for endpoints Rust has not built, and fine-tuning with the Rust lane later. This note is the list of what the thin shell will call, so the Rust side can meet the same paths and shapes when it lands.

Facts measured 2026-12-25 on `feat/rust-migration` at `568d20262`:

- `backend/crates` has no `cms-admin-api`; `cms-web` listens on `127.0.0.1:28992` (`backend/crates/cms-web/src/main.rs:98`).
- `verify/web/ported.txt` lists 54 paths and covers all 52 Next `route.ts` files (`verify/web/api-shapes.toml`); the 10 SSE streams are among them.
- `cms-web` has no `/api/auth/refresh` route. `cms-auth` already tests refresh-family rotation and `cms-web-core/src/error.rs:142` tests the D13 `session_expired` body.
- No REST route exists for the Server Action domains below; the panel's client imports them heavily (for example contests 16 files, audit 10, adminPermissions 10, docker 8, services 7, schedules 7, configTomlActions 5, securityBlocks 5).

## Conventions we code against

- Base path `/api/...`; browser uses same-origin, SSR uses `CMS_ADMIN_API_INTERNAL_URL` (default `http://cms-admin-api:8889`).
- Success envelope: `{ "success": true, ...payload }`, matching what the current `route.ts` handlers return.
- Failure: `{ "success": false, "error": "message", "errors"?: { "field": "message" | ["message"] }, "code"?: "..." }`.
- Field errors use HTTP 422 with the `errors` map keyed by field path; `useDraftForm` already maps that shape onto the form fields.
- Unrecoverable auth: HTTP 401 with `{ "code": "session_expired", "redirect": "/login" }` (D13); open SSE streams emit `event: session_expired`.
- Permission denial: HTTP 403 with the same failure envelope. Permission keys stay the existing `module:verb` keys.
- Every list endpoint accepts the URL query keys `page`, `perPage`, `search`, `sort`, `order` where it has a table, plus the route's own filters. Responses that paginate include `rowCount` (or `total`).
- SSR forwards `Cookie`, `X-Request-Id` and `X-Locale`. `X-Request-Id` is echoed for tracing.

## Auth and session (`/api/auth/*`)

These are the first slice and have no Rust route today.

- `GET /api/auth/session`: 200 `{ success: true, admin: { id, username }, permissions: string[] }`; 401 `{ code: "session_expired", redirect: "/login" }`. Replaces `getSession`, `readSessionStatus` and `getFreshPermissions` in the authenticated layout.
- `GET /api/auth/captcha-state?username=`: `{ success: true, required, enabled, provider, siteKey, threshold, banThreshold }`.
- `POST /api/auth/login`: JSON `{ username, password, captchaToken?, captchaProvider? }`; 200 sets the rotating access and refresh cookies (HttpOnly) and returns `{ success: true, admin: { id, username } }`; refusals return `{ success: false, error, captchaRequired?, captchaProvider?, captchaSiteKey? }` with 401 (bad credentials), 429 (rate limited) or 400 (missing fields).
- `POST /api/auth/logout`: clears both cookies, returns `{ success: true }`.
- `POST /api/auth/refresh`: D13, no body, 200 on rotation, 401 `{ code: "session_expired" }` when the family is dead or replayed.
- The authenticated layout, the page authorization adapter and the login page already read and post these endpoints; the remaining old `getSession` and permission helpers stop reading Prisma and call `GET /api/auth/session` through `serverApiFetch` with `cache: 'no-store'`.
- Proxy and sign-out: the shell's proxy will check the session through `GET /api/auth/session` instead of verifying a local JWT, and the sign-out handler will forward `POST /api/auth/logout` and relay its `Set-Cookie` headers. Please confirm the access and refresh cookie names, paths and attributes, and keep the logout response's `Set-Cookie` headers answerable over the internal hop.

## Endpoint families still missing

Method and path only; the exact request and response bodies will be the Zod contracts in `admin-panel/src/lib/api/contracts/` as each slice lands, and those contracts are the shape Rust should match.

- Admins and access: `GET /api/admins?sort=`, `POST /api/admins`, `PUT /api/admins/[id]`, `DELETE /api/admins/[id]`, `POST /api/admins/[id]/password-reveal`, `GET /api/admins/[id]/access`, `PUT /api/admins/[id]/groups`, `PUT /api/admins/[id]/overrides`, `DELETE /api/admins/[id]/overrides`, `GET /api/admins/access-summary`, `GET /api/access/groups?sort=`.
- Groups and permissions: `GET /api/groups`, `POST /api/groups`, `PUT /api/groups/[id]`, `DELETE /api/groups/[id]` (reason), `GET /api/permissions`.
- Auth-adjacent admin reads and writes: announcements `GET/POST /api/announcements`, `PUT/DELETE /api/announcements/[id]`.
- Config and appearance: `GET/PUT /api/config/values`, `GET /api/config/database-profiles`, `GET /api/config/active-contest`, `GET/PUT /api/appearance`.
- Audit: `GET /api/audit`, `GET /api/audit/[id]`, `GET /api/audit/entities`, `GET /api/audit/submissions/[id]`, `POST /api/audit/export`.
- Backups and restore: `POST /api/backups/run`, `GET /api/backups/list`, `POST /api/backups/selective`, `DELETE /api/backups/[name]`, `POST /api/restore/preview`, `GET /api/restore/preview/[id]/tables`, `GET /api/restore/preview/[id]/samples`, `DELETE /api/restore/preview/[id]`, `POST /api/restore/[id]/validate`, `POST /api/restore/[id]/promote`, `GET /api/restore/[id]/status`.
- Containers, deploy and services: `POST /api/containers/control`, `POST /api/containers/compose`, `GET /api/containers/logs` plus a recorded-read variant for the audit split, `GET/PUT /api/containers/config`, `POST /api/containers/config/reset-restarts`, `POST /api/containers/config/sync`, `POST /api/containers/config/init`, `POST /api/docker/images/pull`, `POST /api/docker/images/rebuild`, `GET /api/deploy/mode`, `POST /api/deploy/contest`, `GET /api/deploy/operations/active`, `POST /api/deploy/operations/settle`, `GET /api/services/status`, `POST /api/services/restart`, `POST /api/services/update-server`, `GET /api/services/dependencies`, `GET /api/services/restart-requirements`, `GET/POST /api/services/wiring` (registry, preview, resync, save and remove actions).
- Evaluation lanes: `GET /api/evaluation/lanes`, `POST /api/evaluation/lanes/assign`, `POST /api/evaluation/lanes/move`, `POST /api/evaluation/lanes/final-open`.
- Limits and search: `GET /api/limit-targets`, `GET /api/search?q=`.
- Monitor: `GET/POST /api/monitor/targets`, `PUT/DELETE /api/monitor/targets/[id]`, `POST /api/monitor/targets/[id]/toggle`, `POST /api/monitor/targets/[id]/test`.
- Notifications: `GET/PUT /api/notifications/settings`, `POST /api/notifications/test`.
- Participations: `GET /api/participations/[id]`, `GET /api/participations/[id]/details`, `PUT /api/participations`, `POST /api/participations/[id]/test-user`, `POST /api/contests/[id]/teams`, `POST /api/participations/[id]/password-reveal`, `GET/POST /api/participations/[id]/messages`, `POST /api/participations/bulk-settings`.
- Questions: `GET /api/questions`, `POST /api/questions/[id]/reply`, `POST /api/questions/[id]/ignore`, `POST /api/questions/[id]/unignore`.
- Ranking: `GET /api/ranking`, `GET /api/ranking/users`, `GET /api/ranking/board-contests`, `GET /api/ranking/override-options`, `GET /api/ranking/users/[id]`, `GET /api/ranking/targets/search`, `GET /api/ranking/impact`, `GET/PUT /api/ranking/appearance`, `POST /api/ranking/credits/save`, `POST /api/ranking/credits/submit`, the shown-target and override families (`/api/ranking/targets`, `/api/ranking/overrides` plus activate and end actions).
- Ranking appearance and credits in use by the shell: `GET /api/ranking/appearance` answers `{ success: true, title, subtitle, organisation, displayName, accessMode ("public" | "protected"), showIdColumn, anonymous, footerText, creditsText, credits, theme, scoreFormat, perspectives }`; `PUT /api/ranking/appearance` takes the same fields minus `credits` and answers `{ success: true, appearance }` or the failure envelope; `POST /api/ranking/credits/save` takes `{ credits }` (the JSON text) and answers `{ success: true }` or the failure envelope.
- Schedules: `GET /api/backup-schedules`, `POST /api/backup-schedules`, `PUT/DELETE /api/backup-schedules/[id]`, `POST /api/backup-schedules/[id]/toggle`, `GET /api/backup-schedules/[id]/runs`, `POST /api/backup-schedules/runs/[id]/settle`, `GET /api/backup-locations`.
- Security: `/api/security/blocks` (read, queue unban, unlock lockout, login activity, clear activity), `/api/security/exemptions` (read, grant, revoke), `/api/security/patching` (state, findings page, waivers, bulk waiver), `/api/security/tls` (state, renew), `/api/security/waf` (state, save, apply, restart).
- Statements and attachments: the ported `GET/POST /api/statements`, `DELETE /api/statements/[id]`, `POST /api/attachments`, `DELETE /api/attachments/[id]` plus digest reads and statement/attachment additions already named there.
- Submissions writes in use by the shell: `POST /api/submissions/[id]/comment` body `{ comment }` answers `{ success: true }`; `POST /api/submissions/[id]/official` toggles (optional `{ reason }`) and `POST /api/submissions/batch/official` body `{ ids, official, reason? }` answers `{ success: true, updated }`; `POST /api/submissions/[id]/recalculate` body `{ type: "score" | "evaluation" | "full", options: { reason, datasetId? } }` answers `{ success: true, message?, datasetId?, timedOut? }` or the failure envelope; the batch preview routes `/api/submissions/batch/recalculate/preview` and `/api/submissions/batch/comment/preview` take `{ kind: "scope", scope: { contestId?, taskId?, userId? } }` or `{ kind: "ids", ids }` and answer `{ success: true, matched, willProcess, capped, limit }`; the batch apply routes `/api/submissions/batch/recalculate` and `/api/submissions/batch/comment` take the same target plus `type` and `options` (recalculate) or `comment` (comment) and answer `{ success: true, processed, succeeded|updated, failed, capped, outcomes, error? }`. `GET /api/submissions/field-access` stays a want for field-access consumers (no shell caller yet).
- Teams: `POST /api/teams`, `DELETE /api/teams/[id]`, `GET /api/teams/[id]/edit`, `GET/POST /api/teams/[id]/members` and the username-add and participation-settings actions.
- Users: `GET /api/users/ids`, `GET /api/users/[id]/edit`, `POST /api/users/[id]/password-reveal`; the ported `/api/users` family otherwise stays.
- Tasks and contests extras: `POST /api/contests/[id]/tasks` and `DELETE /api/contests/[id]/tasks/[taskId]`, `PUT /api/contests/[id]/settings`, `POST /api/contests/[id]/participants`, `DELETE /api/contests/[id]/participants/[userId]`, `GET /api/contests/[id]/edit`, `GET /api/contests/available`, `GET /api/contests/bound`, `GET /api/contests/shard-bindings`, `POST /api/contests/[id]/activate`, `GET /api/contests/countdown`, `POST /api/contests/accounts/rotate`, `GET /api/contests/[id]/roster`, `PUT /api/contests/[id]/teams/[teamId]`, `POST/DELETE /api/contests/[id]/teams`, dataset actions beyond the ported reads, testcase public toggles, task settings and diagnostics beyond the ported routes, worker config `GET/PUT /api/workers/config`, and `GET /api/stats`.
- Contests list and detail reads in use by the shell: `GET /api/contests?page=&perPage=&search=&sort=&dir=` answers `{ success: true, contests: [{ id, name, is_active, start, stop, timezone, _count: { contest_tasks, participations } }], totalPages, total? }` (the ported `/api/contests` answers POST only); the record tabs read `GET /api/contests/[id]/summary`, `/overview`, `/tasks`, `/participants`, `/settings`, `/countdown` and `/roster` with the `Contest*Data` shapes from the shell's contracts.
- Contest and participation writes in use by the shell: `POST /api/contests/[id]/tasks/batch` answers `{ success: true, changed }` for body `{ action: 'attach' | 'detach', taskIds }`; `POST /api/contests/[id]/participants/teams` takes `{ teamId, hidden?, unrestricted? }` and answers `{ success: true, added }`; `DELETE /api/participations/[id]` removes a participation and `POST /api/participations/[id]/test-user` marks it as a test user. Single-step writes answer `{ success: true }` or the failure envelope.
- Tasks list and record reads in use by the shell: `GET /api/tasks?page=&search=&sort=&dir=` answers `{ success: true, tasks: [{ id, name, title, contest_tasks: [{ contests: { id, name } }], statements: [{ id }], datasets_datasets_task_idtotasks: [{ id, ... }], _count: { submissions }, diagnostics }], totalPages, total? }` (the ported `/api/tasks` answers POST only); the record tabs read `GET /api/tasks/[id]/summary`, `/overview`, `/datasets`, `/files` and `/settings` with the `Task*Data` shapes from the shell's contracts.
- Users record reads in use by the shell (the ported `GET /api/users` list shape stays as captured): `GET /api/users/ids?search=` answers `{ success: true, ids }`; `GET /api/users/[id]/summary`, `/profile`, `/teams` (answers `{ success: true, memberships }`), `/history` and `/edit` answer the `User*` shapes from the shell's contracts; `POST /api/users/[id]/password-reveal` answers `{ success: true, kind: "bcrypt" }` or `{ success: true, kind: "plaintext", value }`.
- Teams list and record reads in use by the shell: `GET /api/teams?sort=&dir=` answers `{ success: true, teams: [TeamSummary] }` (the ported `/api/teams` answers POST only); `GET /api/teams/[id]/summary`, `/edit`, `/members` (answers `{ success: true, members }`) and `/contests` (answers `{ success: true, contests }`) answer the team shapes from the shell's contracts. `POST /api/teams/[id]/members` takes `{ contestId, usernames }` and answers `{ success: true, added?, missing? }`; `POST /api/contests/[id]/participation-settings` takes `{ userIds, settings }` (hidden, unrestricted, extra_time_seconds, delay_time_seconds, ip) and answers `{ success: true, updated? }`.
- Submission record reads in use by the shell: `GET /api/submissions/[id]/summary`, `/results`, `/logs`, `/evaluation`, `/source` (readable or hidden source union), `/previous` and `/judging-state` answer the `Submission*` shapes from the shell's contracts; the ported `GET /api/submissions/[id]/testcase/[testcaseId]` keeps its captured shape.
- Submissions list and record history in use by the shell: `GET /api/submissions?page=&contestId=&taskId=&userId=&search=&sort=&dir=` answers `{ success: true, submissions: [{ id, participation_id, task_id, timestamp, language, comment, official, tasks: { id, name, title }, participations: { users: { username }, contests: { name } }, submission_results: [{ score, compilation_outcome, evaluation_outcome }], files: [{ filename, digest }] }], totalPages, total }` with `timestamp` as an ISO string; `GET /api/audit/submissions/[id]` answers `{ success: true, data: [{ id (string), actor_id, actor_name, timestamp, verb, result, reason, before_values, after_values }] }`.

## What the frontend will do while this is open

- Add the Zod contracts under `admin-panel/src/lib/api/contracts/` and typed call helpers over `apiClient` and `serverApiFetch`.
- Migrate the slices in plan order (Auth, Admins, Groups; then Contests, Tasks, Users, Teams; then Submissions, Ranking, Communications; then Infrastructure, Security, Backup, Settings).
- Use an in-test fake API (`tests/fakes/`) for any path Rust has not built; no production fallback silently points at a missing endpoint.
- A Server Action file, its `route.ts` counterpart and the Prisma/DB packages are deleted only after the slice's parity proof and the user's separate approval.
- Live browser verification is deferred to the F-3 cutover; the browser pass and the Rust endpoint fine-tune are tracked together.

## Response wanted from RM0

A reading of this list that names, for each family, whether the Rust lane will use the proposed path or another one, and the commit where the route is answerable. Contract changes stay in RM0 and are raised here before either lane edits the other's tree.
