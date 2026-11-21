# Migration plan — the Rust trunk

**Status:** active. Supersedes nothing; it composes `REQUIREMENTS.md` (what must stay true),
`INVENTORY.md` (what exists), `MIGRATION-OPTIONS.md` (what was considered) and `THREAT-MODEL.md`
(what must not open). Those four stay the single source for their own facts — this file does not
restate them, it binds them to an order of work.

Read `OPEN-QUESTIONS.md` first: five of its blocking questions were answered on 2026-11-21 and are
recorded there with their evidence.

## 0. Decision record

| # | Decision | Chosen | Evidence |
|---|---|---|---|
| D-1 | End state | **Full replacement**: every process in every compose stack runs Rust; the Next panel keeps its UI and becomes an API client; the Python admin and contest servers retire | operator, 2026-10-16 and reaffirmed 2026-11-21 |
| D-2 | Shape | **One Cargo workspace (`backend/`), one API image**, per-hostname `/api` is proxy path routing and what differs is the authorization scope | operator, 2026-10-16, form choice A |
| D-3 | Trunk | **`origin/feat/backend-rust`**. Every slice is cut from it, `origin/major/admin-panel` merges into it at slice boundaries, and production deploys from it | operator, 2026-11-21 |
| D-4 | Which head was the Rust line | resolved, not chosen: `cms-docker-rust`'s local branch is a *rebased copy*. Of its five commits, four carry the same `patch-id` as the origin commits already there (`bb642f48`, `1c3a46c4`, `a164a9bb`, `8e498c81`), and the fifth (`2b91fade`) is the same test restoration origin holds as `c7570973`. Origin is 18 commits ahead and is the only head that can carry slices | `git cherry -v` + `git patch-id --stable`, 2026-11-21 |
| D-5 | Template engine | **minijinja**, `UndefinedBehavior::Strict`, rendering today's `.html` files **unchanged** | Python already runs `StrictUndefined` (`src/cms/server/jinja2_toolbox.py:28,294`), so strict-minijinja is behaviour parity rather than a behaviour change. askama was rejected: it needs every template rewritten, which puts two copies of 77 templates in flight until the last slice |
| D-6 | Web framework | **axum 0.8.x** + tower/tower-http | already the repo's framework in `ranking-web`; one middleware model (auth, limits, tracing, headers) for twelve processes. actix-web would be a second stack; `poem` last released 2025-07-28; `rocket` is threaded and outside tower |
| D-7 | Data layer | **sqlx 0.9**, `query!`/`query_as!` compile-checked against the schema | already the repo's layer (`backend/Cargo.toml`, `ranking-web`); the compile check is the silent-break gate (G-1) |
| D-8 | Rate limiting | **not** `tower_governor`; a Redis token bucket against the existing `redis-rate-limit` service | in-process counters are wrong for a multi-container deploy, and the last `tower_governor` release is 2025-08-14 |
| D-9 | First slice | **S-1 render parity + the equivalence harness** (classic admin, read-only) | this section's §5 |

## 1. What stays Python, deliberately

| Component | Why it stays | Until when |
|---|---|---|
| `src/cmstestsuite/` (22,786 lines) | it *is* the equivalence oracle: the functional suite already describes the participant path | forever — the replacement is measured against it, not instead of it |
| `cmscontrib` operators (26 CLIs) | ported one command at a time; each keeps its name and arguments (REQ-F05) | slice S-8 |
| the database schema and its RLS/role SQL | unchanged by this work (REQ-F08); the generator that emits it moves from Prisma to the Rust declaration later, as its own slice | after S-6 |
| upstream CMS sync | see `CONTEXT.md` — the merge cost is accepted and paid per replaced service | — |

## 2. Baseline drift — the numbers are the first thing to regenerate

`INVENTORY.md` was measured against `feat/requirements-catalog` (`b6103ed9`). The two live lines have
moved apart since, and the counts already disagree with the code:

| Surface | `INVENTORY.md` says | measured on `major/admin-panel` @ 2026-11-21 |
|---|---|---|
| Python admin routes | 75 | **76** (`src/cms/server/admin/handlers/__init__.py`) |
| Panel API route files | 28 | **52** (`admin-panel/src/app/api/**/route.ts`) |
| Panel server-action files | 29 | **66** (`admin-panel/src/app/actions/*.ts`) |
| Panel size | 29k lines | **101,815 lines / 1,023 files** |
| Python total | — | **164,140 lines / 856 files** |

Divergence between the lines, measured: `origin/feat/backend-rust` is 122 commits off the merge base
(`b23a8fbf`), `major/admin-panel` is 1,613, and **40 files changed on both sides** — so the
reconciliation is a real merge with a bounded conflict set, not a fast-forward.

**Consequence, and it is a rule of this plan:** no hand-written inventory is authoritative. The
feature list is *generated* from the trunk at the commit being worked (§4), and a stale copy fails
the gate.

## 3. Three axes, and what never multiplies

Layer and the coverage rule are `TEAM-WORKFLOW.md` §2 (L1 contract · L2 logic · L3 security ·
L4 failure · L5 efficiency · L6 UI/UX · L7 prod · L8 record). A migration adds two things that
workflow does not carry:

**The domain axis** — one column per thing that can be ported wrongly:

| Domain | The question the column answers |
|---|---|
| D01 RPC surface | does every method, argument and reply of a service exist, with the same framing, secret check and 1 MiB cap? |
| D02 HTTP surface | does every route exist with the same method, status codes, redirects and payload? |
| D03 Render | does the same request render byte-identical HTML from the same template file? |
| D04 Data | same rows, same transaction boundary, same isolation level, same RLS actor |
| D05 AuthN | login, bcrypt/plaintext prefixes, session cookie, lockout, CAPTCHA, exemption |
| D06 AuthZ | one permission registry, `all:all` expansion, field-level rules, group+override resolution |
| D07 Audit | every mutation writes its append-only row before the change commits |
| D08 Grading | task types, score types, sandbox isolation, evaluation lifecycle |
| D09 Queue/worker | backpressure, fairness, per-participant limits, worker registry |
| D10 Files | large objects, digests, statements, attachments, path traversal |
| D11 Config | every TOML section and key keeps its meaning and its default |
| D12 Ops | container control, deploy, TLS/WAF, backup/restore, monitoring, CLI entry points |

**The perspective registry** (`PERSPECTIVES.md`) is append-only: entries are added, never deleted, and every entry
must appear as `proved` or `n/a — <why>` for every slice that touches its domain.

**What never multiplies** (unchanged, restated because a migration is where it gets violated):
one writer per file set · one landing queue · one adjudicator · **one implementation per concept** —
the Python unit is deleted in the same slice that replaces it, because a retired-but-present
implementation is a second source of truth that will drift while nobody is looking.

## 4. The feature inventory contract

`docs/backend-migration/FEATURES.tsv` — generated, not authored. One row per ported unit:

```
unit_id  kind  path  symbol  domain  panel_equivalent  python_tests  rust_test  state  slice
```

`kind` ∈ route · rpc_method · server_action · api_route · cli · tasktype · scoretype · template ·
config_section. `state` ∈ `todo · ported · parity-proved · retired`. `panel_equivalent` names the
panel route/action that must call the *same* backend function — that column is how "both admins use
one call path" is checked instead of asserted.

**Gate:** a row whose `state` is not `parity-proved` or `retired` fails the build for the slice that
owns it, and a row whose `path` no longer exists but whose state is not `retired` fails too. That
second half is the anti-silence rule: a feature cannot disappear by being deleted from the tree.

## 5. Silent-break gates

The failure this migration fears is the 2026-10-15 one: a task with no active dataset was skipped,
the announcement carried an empty task list, and the reader's forgiving fold dropped every row whose
task it did not know — for five hours, silently. Rust must make that class impossible, not unlikely:

| Gate | Mechanism | What it makes impossible |
|---|---|---|
| **G-1** | `sqlx::query!`/`query_as!` | a query that outlives a schema change — it fails the compiler |
| **G-2** | `cargo sqlx prepare --check` in CI | a stale query cache shipping with a changed schema |
| **G-3** | domain states are closed enums; no `unwrap_or_default`, no `Option` where a state machine belongs; `#[non_exhaustive]` on wire enums with an explicit `Unknown` arm | "no dataset" degenerating into "empty" |
| **G-4** | minijinja `Strict` | an undefined template variable rendering as a blank |
| **G-5** | the FEATURES.tsv gate (§4) | a feature disappearing into a deleted file |
| **G-6** | differential replay: recorded requests and submissions replayed against Python and Rust, comparing status, headers and body (HTML compared after a normalised-whitespace pass, and only where the templates are the same file) | "it looks right" |
| **G-7** | `deny.toml` + licence gate (already present) | a supply-chain surprise |

Every gate ships with its negative control: a mutation that must make it fail, run once and recorded
(`falsifiable-checks`).

## 6. Slices

Each slice is a vertical cut: one surface, end to end, with its own parity proof and its own
deletion of the Python it replaces. Order follows "what proves the riskiest assumption cheapest",
not "what is easiest".

| # | Slice | Surface | Parity gate | Retires |
|---|---|---|---|---|
| **S-0** | Trunk reconciliation | merge `origin/major/admin-panel` into `origin/feat/backend-rust` | both gates on the merged tree: panel `tsc`/`lint`/tests **and** `cargo fmt --check`/`clippy -D warnings`/`test`; FEATURES regenerated | nothing |
| **S-1** | **Equivalence harness + render parity** | `cms-svc` router, minijinja `Strict`, session/auth, the 59 admin templates | byte comparison of every admin page against Python on one seeded database, logged-in and logged-out, TH and EN | — |
| **S-2** | Admin read routes | the remaining admin GET routes, `/file/:digest/:name`, `/render_markdown` | path-by-path differential replay + G-6 | `cmsAdminWebServer` GET handlers |
| **S-3** | Admin write routes | every mutating admin route, with the audit row in the same transaction | mutation matrix: each write applied to both stacks, resulting rows and `audit_log` compared | `cmsAdminWebServer` write handlers |
| **S-4** | Panel shell-outs → ops API | docker control, deploy, backup/restore, worker stats, TLS/WAF | one endpoint per shell-out module, permission + audit proven, panel calls it through the generated client | 22 panel shell-out modules |
| **S-5** | Panel data paths | reads, then writes, through the API; Prisma leaves the panel | panel's own test suite on the API client, plus row-level comparisons | `admin-panel/src/lib/prisma.ts` as a data path |
| **S-6** | Background services | log, resource, scoring, checker | RPC-level differential: same requests, same replies, same logs | the four Python services |
| **S-7** | Evaluation + worker | evaluation service, worker pool, sandbox selection | replay of real submissions per task type through both; score equality, not score similarity | `EvaluationService`, `Worker` |
| **S-8** | CLI + DB tools | 26 operators, `cmsInitDB`, `cmsDropDB` | same arguments, same effect, same exit codes, on a scratch database | `cmscontrib` |
| **S-9** | Contest web server | participant surface, last | `cmstestsuite` functional run + the operator rehearsal (REQ-F11) | `cmsContestWebServer`, and with it the Python core |

Ranking is already Rust (`ranking-web`, 11,697 lines) and is not a slice; its `/config` and `/logo`
surfaces still need their parity rows in FEATURES.tsv.

**Cutover rule for every slice:** the Rust process runs *beside* the Python one in the same stack,
the proxy decides per hostname/path which one answers, and a slice is promoted only after its parity
gate is green on production-shaped data. Nothing restarts a stack mid-contest.

## 7. The council for a migration

`TEAM-WORKFLOW.md` §3b stands. Four seats are added because a migration fails in ways a greenfield
change cannot:

| Seat | Instrument | Must return | Refuses to pass when |
|---|---|---|---|
| **equivalence** | runs the oracle (`cmstestsuite`, recorded replays, byte compare) | pass/fail per case, and the diff | it only ran unit tests |
| **inventory** | regenerates FEATURES.tsv from the tree at the slice's SHA | the delta: rows added, removed, still `todo` | a row changed state without a test |
| **migration-counter** | argues the slice is wrong | the two systems' remaining difference, named | it can name no observable difference |
| **delete-auditor** | proves the retired unit is gone and unreferenced | grep + build output | a Python path still answers or is still imported |

The last one is the seat that keeps "no duplication" true over ten slices: replacement *and*
deletion land together or the slice does not land.

## 8. Exit criteria

The migration is done when, on the deployed trunk:

1. every `FEATURES.tsv` row is `parity-proved` or `retired`;
2. no compose stack starts a Python service except `cmstestsuite`;
3. the panel starts no Prisma query and no `child_process`;
4. G-1…G-7 are green in CI, each with a recorded negative control;
5. the functional suite passes against the Rust stack, and the operator has run the rehearsal
   (REQ-F11);
6. every row of `THREAT-MODEL.md` has a Rust-side test that fails when the defence is removed.

## 9. Open questions

`OPEN-QUESTIONS.md` is the register. Answered 2026-11-21: OQ-00, OQ-01, OQ-09, OQ-11, OQ-13.
Still open and blocking their own slice, not this plan: OQ-02 (deployed branch today), OQ-04 (per-caller
RPC identity), OQ-05/OQ-06 (RLS exemptions), OQ-07/OQ-08 (how participant parity is signed off, which
formats), OQ-10 (container control without a Docker socket), OQ-03 (upstream pin).
