# System migration to Rust — the plan and the slices

Everything the Python CMS does, re-expressed as crates in the `backend` workspace, except the
frontend (`admin-panel`, Next.js/TypeScript), which keeps its own session and is untouched here.

Strategy: **OPT-3, the strangler** (`MIGRATION-OPTIONS.md:OPT-3`). One service at a time, each made
to speak the RPC protocol that is already preserved, so a step can land and be verified without the
rest of the system having moved. `OPT-4` (single cutover) is rejected because a failure in it cannot
be attributed to one component; `OPT-5` (shadow run) stays available per slice as the verification
method — it is a way to check a step, not a different way to move.

Status of this document: the slice order and sizes below were **measured** on
`feat/rust-trunk-reconcile` at `937c06e3`. The deliverable of each slice is a done-condition, not a
prose goal; a slice that cannot state its check is not in the list. Reconciled 2026-11-27 against
`feat/rust-trunk-reconcile` @ `b0845140` (this lane's base): every status and blocker row the trunk
contradicts is corrected below with its command; the historic measurements stay as measured.

---

## 1. What is already Rust, and what is not

| Component | Now | Files / lines | Ships from |
|---|---|---|---|
| `backend` (5 crates) | **Rust** | 151 / 21,343 | `Dockerfile`, `cms-docker-core` |
| `ranking-web` | **Rust** | 62 / 11,729 | `Dockerfile:201` → `cms-ranking` |
| `tools/cms-tui` | **Rust** | 100 / 14,722 | `.tools/cms-tui/cms-tui-linux-x86_64` |
| `tools/sec-digest` | **Rust** | 50 / 5,953 | CI |
| `src/cms/server` | Python | 59 / 13,341 | `cms-contest-web-server` |
| `src/cms/grading` | Python | 43 / 8,452 | in-process |
| `src/cms/db` | Python | 21 / 6,816 | in-process |
| `src/cms/service` | Python | 13 / 4,628 | 7 containers |
| `src/cmscommon` + `cms/conf,io,log,locale,util` | Python | 23 / 4,913 | in-process |
| `src/cmscontrib` | Python | 81 / 11,057 | 81 CLI tools |
| `src/cmsranking` | Python | 13 / 2,441 | **nothing — already superseded by `ranking-web`** |
| `src/cmstaskenv` | Python | 3 / 1,093 | worker containers |
| `src/cmstestsuite` | Python | 144 / 22,786 | test harness |
| `src/setup.py` + `src/install.py` + `src/docs/*.py` | Python | 4 / 736 | packaging |

Covered by the goal's six areas: **405 files, 76,707 lines**. Adding the 4 root files the goal also
names as part of `src/`: **409 files, 77,443 lines** — which is every `.py` under `src/`, nothing
left over.

**Historical only.** These figures were measured at `937c06e3`. Re-measured at `0f5fd4dd` on
2026-11-28: **397 files, 73,325 lines** (396 regular files plus one symlink fixture), with
`src/cmsranking` absent because S-4 landed. The 409/77,443 and 405/76,707 numbers are not current
and never satisfy a done-condition.

### 1.1 The two corrections that change the work

- **`src/cmsranking` is dead code.** `Dockerfile:201` copies the Rust `cms-ranking` binary in; no
  compose service runs the Python module; the only remaining importers are
  `src/cmstestsuite/unit_tests/ranking_credits_test.py:35` and `src/cmstestsuite/coverage.py:39`.
  Its slice is a deletion plus a test port, not a 2,441-line rewrite.
- **`backend` already owns the RPC transport.** `cms-proto/src/codec.rs:3` names
  `src/cms/io/rpc.py` as the contract it re-expresses, and `cms-svc/src/lib.rs:3` names
  `RemoteServiceClient._run`. So slice 0 is *finish and prove*, not *start*.

### 1.2 The runtime surface, counted

The goal is "no Python in any runtime path". Measured on `feat/rust-trunk-reconcile`
at `637c88e9`:

| Touchpoint | Count | Where |
|---|---|---|
| Services whose command is a Python entrypoint | **4 of 39** | `admin-web-server` → `cmsAdminWebServer`, `contest-web-server` → `cmsContestWebServer`, `evaluation-service` → `cmsEvaluationService`, `proxy-service` → `cmsProxyService` |
| Services already Rust | 6 | `cms-log-service`, `cms-resource-service`, `cms-scoring`, `cms-checker`, `cms-worker`, `cms-ranking` |
| Healthchecks that shell out to `python3 -c` | **4** | `docker-compose.yml:194,240,376,419`; two still `pgrep` the Python process name |
| Image steps that install or run Python | **2 (+4 packages)** | `Dockerfile:75-78` installs `python3`, `python3-dev`, `python3-pip`, `python3-venv`; `:208` runs `python3 src/install.py venv`; `:223` runs `python3 install.py cms --devel` |
| Shell scripts invoking python | **15** | `scripts/*.sh` |
| CI lines naming python | 13 | `.github/workflows/ci.yml` |

That is the unit the ratchet counts, and the reason the packaging slice cannot be
"done" by the image alone: four services, four healthchecks, two image steps,
fifteen scripts and thirteen CI lines all have to reach zero, and each service
counts only once its command is a Rust binary.

**Historical only.** The four-service table above was measured at `637c88e9`. Re-measured at
`0f5fd4dd` on 2026-11-28:

| Touchpoint | Current count | Evidence |
|---|---:|---|
| Python service commands | **2** (`cmsAdminWebServer`, `cmsContestWebServer`) | `docker-compose.yml` command blocks |
| `python3 -c` healthchecks | **3** (log, resource, evaluation) | `grep -c 'python3 -c' docker-compose.yml` |
| Dockerfile lines naming Python | **6** (4 packages + 2 install steps) | `grep -nE 'python3|install.py' Dockerfile` |
| Shell scripts invoking Python | **15** | `grep -rlE 'python3|python ' scripts/*.sh` |
| CI lines naming Python | **14** | `grep -rniE 'python' .github/workflows/*.yml` |

The register at `dev/migration/COVERAGE-REGISTER.md` carries the row-level classification for every
Python and TypeScript backend file; the ratchet above counts runtime touchpoints, not source rows.

---

## 2. The dependency graph, as measured

Import edges across areas, from an AST-free scan of every `from cms… import` in `src/`:

```
cms.server      -> cms.db          70
cmstestsuite    -> cms.{grading,db,server}   81
cms.service     -> cms.db          14   and  -> cms.io  12
cms.grading     -> cms{,.db}       20
cms.db          -> cms{,.grading,.io}  11
cmscontrib      -> cms.db          49   and  -> cms.grading/comon  12
cms.io          -> cms{,.db,.server}   8
```

**The ten modules `cms.{conf,db,grading,io,locale,log,server,service,util}` + `cmscommon` form one
cycle** (Tarjan SCC of the area graph: one component of 10). That is the honest shape: this is a
monolith with a service mesh on top, not a layered stack. Consequences that the slice order must
respect:

1. A **bottom-up order does not exist** for the core. Any "db first" claim is false — `cms.db`
   imports `cms.grading`, `cms.io` and `cms.conf`, and they import it back.
2. The cycle is **broken at the leaves**, not at the root: `cmscommon.*` and `cms.io/rpc.py` are
   imported by everything and import little that is circular. That is why slice 0 targets them.
3. Each later slice therefore **seams on the RPC protocol** (already-implemented in `cms-proto`),
   not on a module boundary. A container that speaks the protocol can be swapped in isolation; a
   Python module cannot.

---

## 3. Slices

Ordered by (a) how many other slices are blocked on it, (b) whether it can be verified alone.
`Blocked by` is a hard edge; anything not listed is independent and can run in a separate lane.

Every line count in the table below is the sum of that slice's source paths, measured with
`find <path> -name '*.py' -exec cat {} + | wc -l`; `src/cms/conf.py`, `log.py` and `util.py` are
single files, not directories. Three rows aggregate and say so in their name, so they read higher
than any one `ls` would suggest:

- **S-2** = `cmscommon` 1,922 + `conf.py` 285 + `log.py` 408 + `util.py` 344 + `locale/` 428 +
  `io/` 2,563 = **5,950**. It is the largest slice outside `cmscontrib` and `cmstestsuite`, and it is
  mostly transport.
- **S-9** is the whole `src/cms/server` tree (13,338) and therefore **contains S-7 and S-8**. Its own
  remainder is 13,338 − 5,651 − 5,376 = **2,311**, which is what it contributes to the total.
- **`src/cms` root also holds `__init__.py` (81) and `plugin.py` (65)** = 146 lines that belong to
  no slice. They are named here rather than left in a difference.

The slices reconcile to the goal's number exactly, computed not estimated:

| | lines |
|---|---|
| sum of slice contributions (S-9 as 2,311) | 76,561 |
| `cms/__init__.py` + `cms/plugin.py`, unassigned | 146 |
| `setup.py` + `install.py` + `docs/` | 736 |
| **every `.py` under `src/`** | **77,443** |

and without the packaging root, the same sum is the 76,707 the six goal areas contain. There is no
residual: 76,561 + 146 + 736 = 77,443, checked against `find src -name '*.py' -exec cat {} + | wc -l`.

| # | Slice | Lines | Blocked by | Done when |
|---|---|---|---|---|
| S-0 | **Reconciliation** (this lane) | — | — | All four gates exit 0 on one tree; the merge is accounted for. **Done at `937c06e3`.** |
| S-1 | **Equivalence harness + render parity** | — | S-0 | A Rust test that starts both stacks against one seeded DB and diffs every HTTP response body and status on the contest + admin surfaces. Exits 0 with a recorded diff of 0, and **fails on a planted one-line behaviour change** (negative control). **Done at `58a6c24b`, branch `feat/rust-S1-equivalence-oracle`: 17 requests over 12 surfaces, 20 unit tests, and falsified both ways by the parent's own run — planted change → exit 1 / `diff=1`; restored → exit 0 / `diff=0`.** |
| S-2 | **`cmscommon` + `cms.io` transport** (+ `conf`, `log`, `util`, `locale`) | 5,950 | S-0 | `cms-proto` covers every `<type>; value` / `@`-annotation and framing case in `src/cmscommon/*.py`, with the Python file deleted per module only when its Rust port's tests pass. Gate: `cargo test -p cms-proto`. **Split three ways, by what actually blocks what: S-2c `datetime` (110) ran FIRST because `cms/db` imports it — done at `2e28ff39`, `feat/rust-S2c-datetime`; S-2a `crypto`+`binary`+`digest` (449) is done pending B1; S-2b `archive`+`conf_parser`+`mimetypes`+`terminal` (739) runs last, because every one of its Python modules still has live Python consumers (`conf_parser` ← `cms/conf.py`, `terminal` ← `cms/log.py` + `cmstaskenv`, `mimetypes` ← 5 files, `archive` ← 3 files) so its "delete the Python file" criterion is only satisfiable by deleting code still in use. `eventsource` (400) leaves the slice entirely — see F1.** |
| S-3 | **`cms.db`** | 6,816 | S-2 | Every query in `src/cms/db/*.py` (21 modules) has a Rust equivalent against the same schema, verified by S-1's harness returning 0 diffs on the admin + contest read paths while the Python service is stopped. |
| S-4 | **Ranking reconciliation** (delete) | 2,441 | S-2 | `src/cmsranking` deleted; `ranking_credits_test.py` ported to `ranking-web/tests`; `Dockerfile:201` unchanged and `bun`/`cargo` gates green. **Done at `b15ebf92`, branch `feat/rust-S4-retire-cmsranking`: 6 of 13 assertions already covered in Rust, 6 ported and falsified, 1 dropped as a genuine duplicate. Verified by absence (0 `cmsranking` refs in `src/`, 0 syntax errors, Dockerfile untouched with 0 mentions) and catches a real licence bug the port fixed: the Rust ranking served one compiled-in AGPL offer URL, so a fork could not point it at its own repository, which `cmsranking/Config.py:41-51` existed to allow.** |
| S-5 | **`cms.grading`** (43 files, 8,452 — measured at `04db7ec8`: **643 ported, 5,598 partial, 2,211 absent**; ≈3,357 lines remain to port, `dev/migration/S5-gap.md`) | 8,452 | S-3 | The six gaps in `S5-gap.md` close in order: the judge that turns an answered run into an outcome (`S-5a`), the 13 language impls (`S-5b`, **merged** `dca96d28`: one struct and one file each, operator's choice over a data table), `Communication`/`TwoSteps` compilation (`S-5c`, **merged** `3acc02b5`), `scoretypes/` (`S-5d1`, **merged** `779a65cc`) + `scoring.py` (`S-5d2`, **merged** `1aa8ffac` — S-5's scoring is complete), the job executor and a `cms-worker` binary (`S-5e`), sandbox write confinement (`S-5f`). `cms-worker` already holds 7,611 lines modelled on grading; a blind port would duplicate it. The worker executes one real submission end to end through the Rust path. |
| S-6 | **`cms.service`** (7 services, 27 RPC methods) | 4,628 | S-2, S-3 | Each of `LogService`, `ResourceService`, `ScoringService`, `EvaluationService`, `ProxyService`, `Checker`, `Worker` replaced one at a time; for each, S-1 exits 0 with that container swapped and the Python one stopped. 27 methods = 27 checked handovers. |
| S-7 | **Contest web server** (`cms.server/contest`, 24 files) | 5,651 | S-1, S-3, S-5 | `cms-contest-web-server` runs the Rust binary; S-1 diff 0 on the whole participant surface; a functional test round-trips submit → score → ranking. |
| S-8 | **Admin web server** (`cms.server/admin`, 22 files) | 5,376 | S-3 | `cms-admin-web-server` runs the Rust binary; the panel's server-side calls pass against it unchanged (the panel is not edited — that is the parity proof). |
| S-9 | **`cms.server` top-level** (captcha, login lockout, middleware, credits) | 2,311 of 13,338 | S-7, S-8 | The security-bearing modules land before the servers that use them; `login_lockout_ledger`, `login_exemption`, `login_refusal`, `captcha*` each carry their own test plus a negative control. |
| S-10 | **`cmscontrib`** (81 CLI tools) | 11,057 | S-3, S-5 | 81 commands. Gate is a table, not a claim: every command in `ls src/cmscontrib/*.py` has a `cms-tui` subcommand or a `tools/` binary, and the table is checked by a script. |
| S-11 | **`cmstaskenv`** | 1,093 | S-5 | Task container entrypoint is Rust; a real task builds and grades. |
| S-12 | **Test harness** (`cmstestsuite`) | 22,786 | S-1…S-11 | The 382-file admin suite and the Python functional suite both run against the Rust system; `coverage.py:39` no longer names `cmsranking`. |
| S-13 | **Packaging** (`setup.py`, `install.py`, `Dockerfile`) | 736 | S-12 | No `python` in any image; `src/` deleted; `make` targets still work. |
| S-14 | **Deletion of `src/`** | — | S-13 | `git rm -r src`; whole-tree gate green; no Python process in `docker compose ps`. |

**S-8 planning is open (2026-11-29).** Lane `.worktrees/rust-S8-admin-web` on
`feat/rust-S8-admin-web` (base `feat/rust-trunk-reconcile` @
`8abfd0e6e041fdd60925cc5491ba22b8c70642a3`) carries the decision-ready
measurement and candidate matrix in `dev/migration/S8-plan.md`; S-8 is blocked
only by S-3, which is done (`PLAN.md:157`). The HTTP stack and the template
engine are **not chosen**: both are operator decisions (Tier C — a new
dependency), one topic at a time.

Two orderings that are **not** negotiable, and why:

- **S-1 before S-5 through S-12.** The harness is the oracle for every later slice. Landing a slice
  before its oracle exists means the "it still works" claim is a self-report.
- **S-9 before S-7/S-8 land in production.** The lockout, exemption and captcha modules are what
  `THREAT-MODEL.md` rests on; porting the server first and the guards after would ship a window
  with no lockout.

---

## 4. Per-slice brief template

Every dispatch carries exactly this and points at the documents instead of restating them:

```
Slice S-N: <one sentence>
Lane:       .worktrees/rust-S-N, cut from feat/backend-rust
May touch:  <exact paths>
Must not:   admin-panel/**, docs/DESIGN*.md, any other lane
Done when:  <the check from §3, verbatim>
Authority:  Tier A inside the slice; Tier C for a new dependency or a schema change
Read:       dev/agent-protocol.md §1 (binding), dev/migration/INVENTORY.md §<n>
            (the behaviour to reproduce), THREAT-MODEL.md §<n> (what must not weaken)
```

### 4.1 Workflow references and the unimplemented route contract

The brief's workflow pointer resolves inside this checkout to `dev/agent-protocol.md` §1 (binding
decision and evidence rules) plus `coordination/PROTOCOL.md` (board claim before edit, chat for
overlaps). `TEAM-WORKFLOW.md` does not exist on this trunk; the hub-root file outside the checkout
is not copied here. The coverage registry is `dev/migration/PERSPECTIVES.md` — append-only, restored
from the read-only `rust-migration-plan/docs/backend-migration/PERSPECTIVES.md`; a slice's coverage
table lists `proved — …` or `n/a — …` for every row it touches, and an unowned row blocks the merge
(§1 Evidence).

`FEATURES.tsv` also does not exist here. It stays an **unimplemented S-1 follow-up contract**:
the route-table identity perspective (P-01) will diff a generated route list against it when a
slice implements that contract. Until then no gate claims it; do not fabricate the file or turn the
pointer into a current gate.

---

## 5. Open, and blocking

| # | What | Blocks |
|---|---|---|
| Q1 | Does `backend` become one crate or stay five, as slices land? | S-3 onwards — it decides which crate owns a function, and moving later is a rewrite |
| Q2 | Is the DB schema frozen for the migration? `OPEN-QUESTIONS.md` OQ-05/OQ-06 say two RLS exemptions are unconfirmed | S-3, S-8 |
| Q3 | Is the contest surface allowed to change at all, or is byte-parity required? | S-7 — decides whether S-1 diffs bodies or only status+shape |
| Q4 | Which of `src/cms/server/admin` and the panel's Python `cmsAdminWebServer` is the surviving admin surface? | S-8 | **Answered by the operator 2026-11-25: A — the panel keeps its UI and calls a Rust write API; its 147 server actions move behind that API, the Python admin's 75 routes and templates are deleted, and one Rust process owns every database write.** S-8 becomes the write API plus a deletion, not a 5,376-line port |
| Q5 | Upstream mergeability: `CONTEXT.md` says a core replacement forfeits it permanently. Confirmed? | everything — this is the cost the goal accepts |

Q5 is the one that can still cancel the plan, and `MIGRATION-OPTIONS.md:OPT-4` already flags it.
It is recorded here rather than assumed.

## 6. Blockers and findings, kept current

| # | What | State |
|---|---|---|
| B1 | **Two crates for S-2a**: `aes` 0.8 and `bcrypt` 0.17. First proposed in `0b76f9f2` on `feat/rust-S2a-crypto-core` with 0 occurrences in `Cargo.lock` at `e418a316`; asked twice 2026-11-22, both forms timed out unanswered. | **RESOLVED — operator approved 2026-11-22** (landing log row for `2f1337db`): `backend/Cargo.lock:12-13` pins `aes` 0.8.4 and `:68-69` pins `bcrypt` 0.17.1; `backend/cms-db/Cargo.toml:7,9` uses both. The earlier "OPEN — operator" row was stale. |
| F1 | **`src/cmscommon/eventsource.py` (400 lines) does not need porting.** Its only Python consumer is `src/cmsranking/RankingWebServer.py:47` — the module S-4 deletes — and the Rust equivalent already exists: `ranking-web/src/events.rs` (accepts `text/event-stream`, the ten-minute close, the media-range matching). It leaves S-2 along with S-4, so S-2 drops 5,950 → 5,550 and S-2b is 739 lines, not 1,139. | Recorded; S-4's deletion is the trigger, so no extra step. |
| F2 | **A pre-existing auth gap the port must carry.** `cms-db/src/auth.rs`'s `PlaintextPassword::matches` authenticates a `plaintext:` row, while `src/cmscommon/crypto.py:213` deliberately refuses one — its own comment: a `plaintext:` row *is* the password, so honouring it hands the account to anyone who can read the database. Nothing calls `matches` on a login path yet, so it is not exploitable today. | **Must land before S-8** (the admin web server). Not S-2a's, which ported the functions faithfully. |
| F3 | **The `cmscommon` cipher is AES-128-CBC with no MAC and an unvalidated padding**, and existing ciphertext lives in the database and `config.toml`. Replacing it is a migration with a dual-read re-encryption path, not a refactor. | **Operator's call, not taken.** Reported by S-2a; the port is byte-compatible instead. |
| F4 | **CI `icons:check` will go red because S-4 deleted the tree it still references.** `admin-panel/scripts/generate-icons.mts:128-130` lists `src/cmsranking/static/img/favicon.ico`, `…/logo.png`, `src/cmsranking/images/logo.svg`; `.github/workflows/ci.yml:523` runs `bun run icons:check` unconditionally and a missing input reads as drift. | **OPEN — the frontend session's files.** Three array entries to delete; not editable from a backend lane. |
| F5 | **A licence bug the port found and fixed.** The Rust ranking served one compiled-in AGPL section-13 offer URL, while `cmsranking/Config.py:41-51` read `source_url` from `cms_ranking.toml` precisely so a fork could point the offer at its own repository. `/config` now takes the URL from the file `/credits` serves, falling back to the constant only when no file can supply it (`b32ffdad`). | Landed with S-4. |
| F6 | **A verification lesson worth keeping.** A negative control is evidence only about the tests its command runs: breaking the licence fallback and running `cargo test --test surface` showed 33 passing and looked like an untested branch, but the guard lives in the **lib** unit tests, which that command never runs. Run the scope that owns the code under test. | Recorded after a false positive on S-4. |

## 7. Landing log

Lanes are merged into `feat/rust-trunk-reconcile` only after the parent re-runs their gate; the merge
commit names the lane tip and the gate result it was accepted on.

| When | Lane | Tip | Gate re-run by the parent | Merge commit |
|---|---|---|---|---|
| 2026-11-27 | `feat/rust-S6d3p-chain` | `93882d08` | workspace fmt/clippy 0; full serial workspace 203 targets / 1,272 passed / 0 failed; seven repo gates 0; panel tsc 0 and vitest 5,141 passed; seven controls red then byte-restored; live PostgreSQL 18.6 chain verified by the panel's own TypeScript verifier | `31cac4a6` |
| 2026-11-27 | `feat/rust-S6d3p-map` | `dcf2441a` | fmt/clippy 0; `cms-db` 71 targets / 415 passed, `cms-evaluation` 9 targets / 107 passed; shard control seen red then restored | `e824fbb1` |
| 2026-11-27 | `feat/rust-panel-refresh` | `88760c81` | all seven repo gates 0; panel tsc 0 and vitest 390 files / 5,141 tests 0; full serial Rust workspace 0; `admin-panel/**` equals `b9599929` | `a3a06808` |
| 2026-11-27 | `feat/rust-S6d3o-invalidate-v2` | `cdbed520` | fmt/clippy 0; invalidation 2/2; commit 7/7; full serial `cms-db` 0; four controls seen red then restored | `0a08040c` |
| 2026-11-27 | `feat/rust-S6d3q-usertest` | `6b39d9e4` | fmt/clippy 0; live inputs 6/6; builders 8/8; full serial `cms-db` + `cms-evaluation` 0 | `a9e80159` |
| 2026-11-22 | `feat/rust-S2c-datetime` | `2e28ff39` | `cargo test -p cms-db --test mapping_datetime` → 7 passed, 0 failed, 2 ignored | `a3a605c4` |
| 2026-11-22 | `feat/rust-S1-equivalence-oracle` | `58a6c24b` | `python3 -m unittest tests/test_render_parity.py` → 20 tests OK | `b282ed4c` |
| 2026-11-22 | `feat/rust-svc-host` | `32db4b41` | `cargo test -p cms-svc` → 25 passed; parent's own mutation of `connection.rs:76` (`Send::Dropped` → `Flow::Continue`) failed `refusals::a_request_without_an_id_closes_the_connection_without_a_reply`, exit 101, then restored byte-identical | `578c743d` |
| 2026-11-22 | `feat/rust-logservice` | `e9158035` | `cargo test -p cms-svc` → 42 passed; parent's own mutation of `recent.rs:12` (`CAPACITY` 100 → 99) failed `log::sink::tests::a_hundred_and_one_warnings_keep_the_newest_hundred_in_order` with left 99 / right 100, exit 101, then restored byte-identical | `57f5be26` |
| 2026-11-22 | `feat/rust-logsvc-bin` | `cd5b6a13` | `cargo test -p cms-svc` → 45 passed; `bash scripts/__test_config_sync.sh` → 24 passed; parent's own mutation (fail-open `required()`) failed the two startup tests in 5.02s, exit 101, restored byte-identical after the parent bounded `run_with` with a watchdog | `4d7a8bad` |
| 2026-11-22 | `feat/rust-svc-surface` | `cc92e0ff` | `cargo test -p cms-svc` → 57 passed; parent's own mutation of `inflight.rs` (condvar loop removed) failed **no** test, so the parent added the missing in-crate assertion; the same mutation now fails at 4.141µs, exit 101 | `9bf7953c` |
| 2026-11-22 | `feat/rust-proc-reader` | `81f45804` | `cargo test -p cms-svc` → 68 passed; parent's own mutation of `procfs_reader.rs:36` (`swap_used` → plain `swap_free`) failed **no** test, so the parent added the swap identity and a per-key memory comparison; the same mutation now fails at exit 101 | `ef3ceadc` |
| 2026-11-22 | `feat/rust-resourcesvc` | `c982c182` | `cargo test -p cms-svc` → 99 passed; parent's own mutation of `machine.rs:122` (`round_ties_even` → `round`) failed `percentages_round_like_python` with left 3 / right 2, exit 101, restored byte-identical | `d800accd` |
| 2026-11-22 | `feat/rust-resourcesvc-sup` | `52406c1e` | `cargo test -p cms-svc` → 119 passed; parent's own mutation of `naming.rs:28` (dropped the hyphen) failed 6 tests including the round-trip, with "autorestart would spawn /opt/cms/bin/cmsworker 0 -c 7 and then not see it", exit 101; process count before/after a full serial run was 1/1, so the suite spawned nothing | `39cc28f3` |
| 2026-11-22 | `feat/rust-resourcesvc-bin` | `a72c4686` | `cargo test -p cms-svc` → 136 passed; `bash scripts/__test_config_sync.sh` → 42 passed; parent's own mutation of `cms-resource-service.rs:141` (malformed `CMS_AUTORESTART` allowed to read as false) failed `an_unreadable_autorestart_value_is_refused_rather_than_read_as_false`, exit 101, restored byte-identical | `99e89a73` |
| 2026-11-22 | (main session) | `af1e0128` | container wiring: `docker compose --profile core config` exit 0 with 8 `CMS_SERVICES` lines intact; `__test_config_sync.sh` 42, `test_image_pins.sh` 77, `test_security_profiles_enable.sh` 114 pass/0 fail; the Dockerfile's build line produces both binaries | `af1e0128` |
| 2026-11-22 | `feat/rust-S2a-crypto-core` | `1fd7f8cc` | **B1 approved by the operator**: `aes` 0.8, `bcrypt` 0.17, `base64` 0.22. Parent's own mutation of `crypto.rs:413` (padding terminator `0x01`→`0x00`) failed 3 tests including `the_cipher_reproduces_the_python_ciphertext_byte_for_byte`, exit 101; restored byte-identical, `cms-db` 94 passed | `2f1337db` |
| 2026-11-22 | `feat/rust-S4-retire-cmsranking` | `b15ebf92` | `src/cmsranking` deleted; 395 Python files remain (was 409). Conflict on 3 rebranded images resolved by deletion after confirming `ranking-web/static/img/` carries the identical brand bytes | `6eaedd21` |
| 2026-11-22 | `feat/rust-S3a-session` | `a2140d61` | first S-3 piece: actor, session, base, drop. `cargo test -p cms-db` → 125 passed, but **the live half skips without `CMS_DB_TEST_URL` and a skip is reported as a pass** — so the parent started `postgres:16-alpine` on 127.0.0.1:15433 and ran them for real: `a_commit_and_a_second_begin_stamps_again` passed, and all three FAIL against a dead port, so they cannot skip silently once the URL is set. Parent's own mutation of `actor.rs:143` (admin id `1..=9`→`1..=10`) failed `every_malformed_shape_is_refused`, exit 101, restored byte-identical | `c07e695a` |
| 2026-11-22 | `feat/rust-S3b-files` + `feat/rust-S3c-users` (parallel) | `9bc48370` / `066a40b4` | file store 1,391 + identity 1,096. Only `lib.rs` conflicted; the resolution dropped the `large_object` re-export and **`cargo check -p cms-db` still passed**, because check does not build test targets and `tests/large_object.rs:14` imports `LargeObject, LargeObjectError, Mode` from the crate root — caught by running the tests. Parent's own mutation of `database.rs:100` (removed the losing writer's `LargeObject::unlink`) failed `a_competing_insert_leaves_one_row_and_no_unlinked_bytes` with "the losing writer's large object was left behind", left 1 / right 0, exit 101, restored byte-identical | `7408c34d` |
| 2026-11-22 | (main session) | — | that dedup test asserted the orphan count over the **whole database**, so one failed run poisoned every later run until the database was dropped — I mistook a restored file for a broken one. Scoped to a floor captured at test start; re-proven three ways: passes with a pre-existing `lo_create` orphan, FAILS with the unlink removed, passes restored | `50a37ea3` |
| 2026-11-22 | `feat/rust-S3d-submissions` + `feat/rust-S3e-contest` (parallel) | `1c6741d4` / `16520948` | task 646 + submission 799, contest 499 + usertest 550. **Both lanes were green alone and the merged tree did not compile** (`E0252: TokenMode defined multiple times`) — each had redeclared the same enum; see the fix row below | `d8e75868`, `5432c958` |
| 2026-11-22 | (main session) | — | consolidated the duplicate `TokenMode` into `cms-db/src/token_mode.rs` (one concept: `contest.py:157` and `task.py:133` use the same constants and differ only in default). Parent's own mutation of `quota.rs:65` (infinite balance refusing as if zero) failed `an_infinite_task_always_offers_a_token` and `two_unlimited_sides_stay_unlimited`, exit 101, restored byte-identical. 104 binaries, 714 passed with a live database | `8549667f` |
| 2026-11-22 | `feat/rust-S3f-util` | `8422a988` | contest/service binding + bootstrap. Parent's own mutation of `binding/active.rs:74` (an empty `is_active` flag made to bootstrap from `CONTEST_ID`) failed `a_fresh_install_is_bootstrapped_only_while_the_table_is_missing`, exit 101, restored byte-identical. Merged tree: 108 binaries, 736 passed, live database | merged |
| 2026-11-22 | `feat/rust-S3g-reads` | `dd53f811` | the deferred 244 lines. Parent's own mutation of `reads/walk.rs:64` (`!submissions && !users` → `||`) failed `the_walk_visits_every_table_and_honours_each_skip`, leaking digests …0006 and …0007 into a walk "without users", exit 101, restored byte-identical. Merged tree: 113 binaries, 760 passed, live database | `4df2295e` |
| 2026-11-22 | `feat/rust-S3h-schema` | `70945d9f` | closes the three gaps: schema creation (DDL obtained by running the reference and dumping it, frozen at `dev/fixtures/cms_schema.sql`, 224 statements split into `cms-db/sql/`), username display/registration, and the team fallback. Parent's own mutation of `username/policy.rs:72` (removing the contest short-circuit) failed `a_contest_denial_is_not_reopened_by_a_user_allow` and `a_contest_policy_decides_for_every_participant`, exit 101, restored byte-identical. Merged tree: 117 binaries, 772 passed, live database | `be01014e` |
| 2026-11-22 | `feat/rust-S3i-pgdump` | `7bb3952f`→`d7b453fe` | dumper from the prod-pinned image, fixture regenerated on PG 15, version check made strict. Parent's own control: the first attempt (deleting a FOREIGN KEY statement) proved only that the DDL runs, not that the comparison sees anything — repaired to `CASCADE`→`RESTRICT`, which failed at statement 187 with "224 statements expected, 224 created", exit 101, restored byte-identical. Merged tree: no host `pg_dump`, 117 binaries, 772 passed | `2461a695` |
| 2026-11-25 | `feat/rust-S6d3i-writes` | `2ab37bd3` | the evaluations row set: the pinned `SELECT * FROM unnest(...)` could not fill three `varchar[]` columns (`42804`), and the statement test read SQL as text, so nothing executed it. Parent's own mutation dropping one `::varchar[]` cast failed `one_object_rows_round_trip_their_per_row_arrays` with `42804`, exit 101, restored byte-identically. Lane gate 62 targets / 396 passed; merged gate **190 targets, 1195 passed, 0 failed, 2 ignored** | `0cc770fd` |
| 2026-11-25 | `feat/rust-S6d3j-commit` | `f82d931b` | one object's batch in one transaction. The audit write was rejected at review — no trigger fills the hash, so rows go back to the chained writer — and the refusal that replaced it made `group_by_object` → `commit` uncallable, fixed to a receipt. Parent's empty-receipt mutation failed `a_batch_hands_its_audit_rows_back`, exit 101, restored byte-identical. Lane gate 63 targets / 400 passed; merged gate **192 targets, 1204 passed, 0 failed, 2 ignored** | `0e9fbddf` |
| 2026-11-25 | `feat/rust-api-surface` | `04eaed30` | the document Decision A needs before a route exists. Documentation only: no code, no gate. Its counts were re-derived by the parent (`239` server actions in 55 files whose first line is the `'use server'` directive; `270` would be the count including files without it), and the Python side matches at 55 | `a0327ee1` |

Gate on the tree after all fifteen merges (`7408c34d`, plus the test fix `50a37ea3`), with a live
database: `cargo fmt --check` exit 0; `cargo clippy --all-targets -- -D warnings` exit 0; `cargo test --
--test-threads=1` → 89 test binaries, 570 passed, 0 failed, 2 ignored, exit 0; `bash
scripts/__test_config_sync.sh` → 42 passed, exit 0; `bash scripts/__check_agent_protocol.sh` → exit 0;
`docker compose config` → exit 0. Serial because the parallel run hits the pre-existing `ETXTBSY` race on
`backend/target/tmp/**/isolate` (`sandbox_launch.rs:79`, `sandbox_drain.rs:57`) — recorded, not fixed.

**`cargo check` is not a gate (learned 2026-11-22).** Resolving the S-3b/S-3c merge in `lib.rs` dropped the
`large_object` re-export and `cargo check -p cms-db` still exited 0 with no error count, because `check`
does not build the test targets. `cms-db/tests/large_object.rs:14` imports `LargeObject, LargeObjectError,
Mode` from the crate root, so the omission only appeared when the tests compiled. Check the tests, not the
library: `cargo clippy --all-targets` and `cargo test`, never `cargo check` alone.

**The copy loop that stopped yielding — RESOLVED (2026-11-22, operator-approved, `b244a8ad`).** The S-3b
report said "gevent: nothing to become", and `store.rs`'s own module doc asserted the same thing: "has no
counterpart and needs none". Both were wrong. `filecacher.py:73`, `:76` and `:774` call `gevent.sleep(0)`
after every chunk, `:774` commented "Cooperative yield", so a large copy does not starve the greenlets
sharing the service. The port had **no suspension point at all** on the file-to-backend path: `Writable::
File::write_all` is a blocking write that returns immediately and `io::Read::read` never suspends, so a
multi-gigabyte copy held its worker for the whole transfer — and submissions are exactly such files. The
doc comment is how the gap survived review, so it is now rewritten to say what the code does and why.

The decision was the operator's because it adds a manifest dependency: `tokio` is now a `cms-db`
dependency, declared once in `[workspace.dependencies]` and referenced by both `cms-db` and `cms-audit`
(the inline version it carried before moved into the same table, so one line owns the version). No crate
entered `Cargo.lock` — it was already there through sqlx's `runtime-tokio`.

The test makes the yield observable rather than assumed: on a `current_thread` runtime a spawned task can
only run if the copy gives the scheduler a turn, so removing the yield fails with "the copy never gave the
scheduler a turn, so it held its worker for the whole transfer" — seen, then restored.

**A skip is reported as a pass, so a green count can prove nothing (found 2026-11-22, S-3a).** The live
database tests return early when `CMS_DB_TEST_URL` is unset, and the harness records that as `ok` — the
lane's `125 passed` and the parent's first `passed=125` both included them without exercising them.
`drop_db` even reported `1 passed` while doing nothing. The check that settles it is to run the suite
against a real server and then against a dead one: start `postgres:16-alpine` on 127.0.0.1:15433 with
the database named to contain `test` (drop refuses anything else), export
`CMS_DB_TEST_URL=postgres://cmsuser:testpass@127.0.0.1:15433/cmsdb_test`, and point the same variable at
a dead port to confirm the tests **panic** rather than pass. Every later S-3 epic will add live tests;
run them this way before believing a count.
**Still open:** `.github/workflows/ci.yml` only `cargo-deny`s `backend/` (line 904) and its identity job
drives the Python suite, so no CI job runs those tests — the proof stays CI-invisible until a backend job
carries a postgres service.

**B1 is resolved (operator, 2026-11-22): `aes` 0.8 + `bcrypt` 0.17 approved, `base64` 0.22 already
transitive.** The rejection reasons are recorded because they are the reason there was no table: openssl
supplies AES-CBC but no bcrypt and drags a C toolchain into the image build; ring and aws-lc-rs expose
AES but have no bcrypt at all; hand-writing either is the thing the quality bar forbids. With it, S-2a
merged (`2f1337db`) and S-4 merged behind it (`6eaedd21`), which unblocks **S-3** (`cms.db`, 6,816
lines) — the largest remaining slice, and the one everything else in the service tier waits on.

**This landing branch is shared with a frontend writer (observed 2026-11-22).** `60eb668d`
("feat(patterns): five page archetypes…", author another Hermes session, 15:55) sits on
`feat/rust-trunk-reconcile` above `cb4b6a3c`, and two `admin-panel/` files were left modified in this
worktree at the same time. Its scope is frontend-only — `git show --name-only 60eb668d` lists nothing
under `backend/`, `src/`, `scripts/` or `dev/` — so it does not endanger the port and is left untouched,
per the rule that another writer's work is read-only. Recorded because it means a merge from this lane
carries frontend commits too: read `git log <base>..feat/rust-trunk-reconcile --name-only` before
describing a merge as backend-only.

Notable in the S-2a port: the padding is **not** PKCS#7 — one `0x01` byte then `0x00` to the block
(`crypto.rs:18`), with the strip reproducing `pt_pad.rstrip(b"\x00")[:-1]`. That is also why the `cbc`
crate was not used: its padding traits describe a scheme this data never used, so chaining is done over
the vetted `aes` core. The cipher is byte-compatible on purpose, because existing ciphertext is already
in the database; the missing MAC remains a named finding (F3), not something the port silently fixed.

### S-3 epic split (the remaining order, recorded so it is not re-derived)

`src/cms/db` is 6,816 lines across 22 files, split by measured size and by import direction:

| epic | files | lines | state |
|---|---|---|---|
| S-3a | `actor` 183, `session` 154, `base` 330, `drop` 84 | **751** | **merged** (`c07e695a`) |
| S-3b | `fsobject` 437 → `filecacher` 954 (filecacher imports `FSObject`, `LargeObject`) | **1,391** | **merged on trunk** — `backend/cms-db/src/filecache/mod.rs` introduced by `9bc48370`; branch `feat/rust-S3b-filecacher` does not exist (`git rev-parse --verify` fails) |
| S-3c | `user` 439, `username/models` 175, `username/resolution` 211, `permissions` 145, `admin` 70, `security_block` 56 | **1,096** | **merged on trunk** — `backend/cms-db/src/user.rs` introduced by `8123e4aa`; branch `feat/rust-S3c-user` does not exist (`git rev-parse --verify` fails) |
| S-3d | `submission` 799, `task` 646 | **1,445** | **merged** (`d8e75868`) |
| S-3e | `contest` 499, `usertest` 550 | **1,049** | **merged** (`5432c958`) |
| S-3f | `util` 568, `__init__` 175 | **743** | **complete** — the 244 deferred reads are closed by S-3g (`4df2295e`) |

The arithmetic, computed rather than asserted: 751 + 1,391 + 1,096 + 1,445 + 1,049 + 743 = **6,475**, plus
`types.py` **248** (already ported into `cms-db`'s `types.rs` long before S-3), `init.py` **52** and
`username/__init__.py` **41** = **6,816**, which is the `wc -l` total. Nothing in the slice is unassigned.

The lane names in the landing log (`feat/rust-S3b-files`, `feat/rust-S3c-users`) are historical
labels, not live branches; both code sets are ancestors of this trunk's HEAD
(`git merge-base --is-ancestor` = yes for `9bc48370` and `8123e4aa`).

**S-3 closure record — the 244-line queue (deferred 2026-11-22, closed by S-3g).** The lane ported the
binding half (`_read_service_binding`, `service_binding`, `active_contest_id`, `_bootstrap_contest_id`,
`contest_binding`, `_resolved_contest`) and deliberately left six reads, on the stated ground that they read
other lanes' tables and would re-create the mixture `util.py` already suffers from. That reasoning was
sound when it was written and is now obsolete: every one of those tables has since landed (`task/`,
`submission/`, `contest/`, `filecache`, `fsobject`). Measured, not estimated:

| function | lines | span in `util.py` |
|---|---|---|
| `get_contest_list` | 19 | 83-101 |
| `is_contest_id` | 11 | 102-112 |
| `get_submissions` | 60 | 355-414 |
| `get_submission_results` | 68 | 415-482 |
| `get_datasets_to_judge` | 23 | 483-505 |
| `enumerate_files` | 63 | 506-568 |
| **total** | **244** | |

That queue is closed by S-3g (`4df2295e`): all six have Rust counterparts on this trunk, checked at
`b0845140` — `get_contest_list` `backend/cms-db/src/contest/reads.rs:36`, `is_contest_id`
`backend/cms-db/src/contest/reads.rs:48`, `get_submissions`
`backend/cms-db/src/submission/search.rs:43`, `get_submission_results`
`backend/cms-db/src/submission/result.rs:107`, `get_datasets_to_judge`
`backend/cms-db/src/reads/dataset.rs:175`, `enumerate_files`
`backend/cms-db/src/reads/files.rs:25`. The heading above records why the queue existed, not its
present state. Also deferred and stated: the two
interactive prompts (`ask_for_contest:113`, `ask_for_active_contest:296`) belong to the CLI crate that asks
them, not here; and the five-second registry TTL cache was dropped, so every binding read is the database's
current answer — a behaviour change worth knowing when a caller expected the reference's staleness.

**S-3 closure record — the name-level audit (gap found 2026-11-22, closed by S-3h).** The
S-3g lane reported that every function in `src/cms/db` now has a Rust counterpart, and the merge message
repeated it. A mechanical check — every module-level `def` in the 21 Python files compared against the
crate's `fn` names — found 20 without a verbatim counterpart. Most are covered under another name or by the
type system, and four were deliberately left out (the two interactive prompts, `test_db_connection`,
`custom_psycopg2_connection`). Three are genuine gaps, measured:

| gap | where | size |
|---|---|---|
| **schema creation** — nothing in Rust can create the tables | `init.py:40-52` (`init_db`) plus the DDL compilers `types.py:79-248` (`compile_codename`, `compile_filename`, `compile_filename_schema`, `compile_filename_schema_array`, `compile_digest`), ~170 lines that exist only to emit `CREATE TABLE` | ≈180 lines |
| **username display and registration** — `get_display_usernames`, `get_display_username`, `get_display_name`, `username_config_allowed`, `set_display_username` and their private helpers `_find_record`/`_assert_username_free`/`_append_history`/`_create_username`/`_update_username` | `username/resolution.py:94-133`, `:134-184`, `:185-211` | ≈111 lines |
| **`registerable_teams_query`** — a contest decides, else the team's own flag | `user.py:165-178` | 14 lines |

Confirmed *not* a gap: `resolve_username_config` is ported as `resolve_config` (`username/policy.rs:68`).
The schema gap was the serious one, and it is closed by S-3h (`be01014e`):
`backend/cms-db/src/schema/mod.rs:37` `init_db`, introduced by `3ede338d`, executes the frozen
pg_dump SQL under `backend/cms-db/sql/*.sql`, so a fresh deployment initialises the database from
Rust. The Python `compile_codename`/`compile_filename`/`compile_digest` generators have **no direct
Rust functions by design**: with the DDL dumped from the reference there is nothing left for a DDL
compiler to emit. Recorded as the frozen-DDL choice, not as an unported gap; the heading above
records the state when the gap was found.

### Crate layout: `cms-worker` is three crates, and the split is measured (2026-11-23)

`ARCHITECTURE.md` names 16 crates and the tree had 5 because `cms-worker` was carrying three of
them at once. The split is now evidence-driven, not scheduled by taste:

| crate (ARCHITECTURE.md) | contents | state |
|---|---|---|
| `cms-sandbox` (:24) | `sandbox/` 1,641 + `measure` + `stats` | **extracted** (`60271227`) |
| S-5e2b job body bridge | `from_body` readers + `write_body` writers; the input/result seam the worker loop needs | **merged** `b6a0ba5e` (see note) |
| S-5e3a execution port | `execute::compile`/`evaluate` over the five task types; configuration refusals become failed results | **merged** `2aa1c228` (see note) |
| S-5e3a2 sandbox archives | `archive_sandbox` calls `Stage::archive`, files a digest map on every result, and deletes independently of keep | **merged** `a5e10c98` (see note) |
| S-5e3b worker execution layer | raw body to typed job to result body; `execute_job_group` envelope, shard stamp and error sentences | **merged** `187b4cf7` (see note) |
| S-5e3c worker binary | environment settings, runtime over `fs-cache-shared`, host binding, `echo`/`quit` lifecycle | **merged** `36b9595b` (see note) |
| S-5e3d worker precache | `precache_files` over `cms_db::FileCache`, shared lock, contest digests and missing-file pass-over | **merged** `1c54022d` (see note) |
| S-5e3e worker deployment | Dockerfile build/copy, compose command/env/healthcheck and config-sync sandbox rendering | **merged** `6bdfee9c` (see note) |
| S-5e3f worker keep | `KEEP_SANDBOX` at every grading close, independent of archiving | **merged** `8233f065` (see note) |
| S-6a outbound client | `cms-svc::Client` connect/call/echo, correlation ids, secret omission | **merged** `9a4a4cfd` (see note) |
| S-6b checker | all-services rows, 90-second liveness rounds, `cms-checker` binary and container entrypoint | **merged** `901a35af` (see note) |
| S-6c1 score details | exact `score_details` / `public_score_details` JSON for Sum and Group | **merged** `aaa394d5` (see note) |
| S-6c2 scoring core | dataset score fields plus pure `score()` producing a `ScoreRow` | **merged** `9cf76eff` (see note) |
| S-6c3 scoring io | candidate discovery, transaction bundle read and score upsert | **merged** `1eb276c0` (see note) |
| S-6c4 scoring library | fair queue, transactional `score_candidate`, score invalidation | **merged** `b6e7cd17` (see note) |
| S-6c5 scoring daemon | `cms-scoring` RPC, sweeper/worker, binary and compose entrypoint | **merged** `b5216bf4` (see note) |
| S-6d1 ES planner | predicates, retry bounds and per-dataset submission/user-test operations | **merged** `2b328100` (see note) |
| S-6d2 ES sweep | four contest-scoped candidate reads and the planned operations built from them | **merged** `a5920ce6` (see note) |
| S-6d3a ES queue | priority-then-timestamp queue, duplicate refusal, cumulative status | **merged** `b5bb73a7` (see note; ancestor of HEAD, gate in §7) |
| S-6d3b ES RPC context | named-object reads, `new_submission`/`new_user_test`, `queue_status` | **merged** `67569040` (see note; ancestor of HEAD, gate in §7) |
| S-6d3c auto managers | task-type manager list, reusing Communication's existing `manager` name | **merged** `39490ba3` (see note) |
| S-6d3d dataset parameters | `task_type_parameters` raw JSON text on both dataset read paths | **merged** `226e6e23` (see note) |
| S-6d3e submission inputs | one read for a submission job's records, files, managers, executables and languages | **merged** `d4bf98eb` (see note) |
| S-6d3f job body export | exact 20/27-key worker bodies with defaults and round-trip tests | **merged** `496b3050` (see note) |
| S-6d3g submission builder | `SubmissionInputs` to the exact compilation/evaluation body | **merged** `3f7de592` (see note) |
| S-6d3h output parser | strict returned-body parsing into storable result fields | **merged** `08d4256c` (see note) |
| S-6d3k worker dispatcher | persistent per-shard client, `execute_job_group`, reply/count refusals | **merged** `c35fefe7` (see note) |
| S-6d3l submission runner | build one submission job, dispatch it, parse every returned body | **merged** `15f00296` (see note) |
| S-6d3m executable replacement | compilation commit clears the old set before inserting the new one | **merged** `604b1697` (see note) |
| S-6d3n complete result read | every `submission_results` column is read before a result is rewritten | **merged** `10608148` (see note) |
| S-5e2a task registry | `TaskType::of(key, params)`; the class-name key vs the human label | **merged** `dd37dd47` |
| S-5e1 method context | `Method<C>` + generic `dispatch`/`Registry`/`Host`; the refactor that unblocks the worker | **merged** `e07a3ec2` |
| S-8b submissions_status | the dashboard's status counts; the reconciliation bucket | **merged** `d69cc587` |
| S-8a admin RPC authorization | `cms-api` crate + the three tiered allowlists; deny-on-wildcard demotes | **merged** `dbff4afb` |
| S-5h parameters | value validation at construction; the silent not-grader fallback | **merged** `c908c696` |
| S-5g messages | `messages.py` table + the `%s` arity contract; the missing-output defect | **merged** `b4966c79` |
| S-5f write confinement | `allow_writing_only` + the symlink-out refusal the reference gets wrong | **merged** `a92a5e2f` |
| `cms-grading` (:25) | job model, **scoring**, language + task-type registry — `tasktypes` 3,763 + `job` 710 + `stage` 734 + `languages` + `steps` | **extracted** (`15ff7cfc`) |
| `cms-svc-worker` (:28) | the service that executes job groups | **library, binary, precache, deployment and keep merged** (`8233f065`); actual deploy open |

The extraction was mechanical **because it was measured first**: `sandbox/` referenced
`crate::tasktypes` and `crate::job` nowhere, while `tasktypes/` referenced `crate::sandbox` in
8 files — one direction, no cycle. The proofs that it is real, each run rather than asserted:
`grep -rn 'crate::sandbox' backend/cms-worker/src | wc -l` → 0; `cargo tree -p cms-sandbox`
names no `cms-worker`; and no re-export shim exists, which is the way a split silently un-splits.

**Consequence for S-5d, and it is why the order changed.** `scoretypes/` and `scoring.py` are
"scoring" in `ARCHITECTURE.md:25`, so they belong in `cms-grading` — a crate that did not exist.
Porting 1,197 lines into `cms-worker` would have meant moving them again the moment the split
landed. So the queue is `cms-sandbox` → `cms-grading` → **S-5d into `cms-grading`** →
`cms-svc-worker` → S-5f → S-5g. Build order, no behaviour change, decided from the record rather
than asked.

**One architecture line is aspirational, and that is recorded not fixed:** `cms-sandbox` does not
depend on `cms-proto` (`ARCHITECTURE.md:24` says it does). The moved code names nothing from it,
and an unused dependency is exactly what the new-code bar forbids; it arrives with the epic that
gives the sandbox a proto type. Verify with `sed -n '/^\[dependencies\]/,/^\[/p' backend/cms-sandbox/Cargo.toml`.

**S-3 IS CLOSED (2026-11-22, `be01014e`) — verified by re-running the check that found the gap.** The same
mechanical comparison (every module-level `def` in the 21 Python files against the crate's `fn` names) now
leaves 10 without a verbatim counterpart, and each was checked rather than waved through:
`registerable_teams_query` → `registerable_teams` (`team.rs`, with the `COALESCE` fallback);
`get_submission_results_for_dataset` → subsumed by the dataset criterion on the results query;
`actor_sql`/`apply_actor`/`apply_actor_session` → the stamping SQL constants and `Session::begin`;
and the five `compile_*` → replaced by the frozen DDL, because with the schema dumped from the reference
there is nothing left for a DDL compiler to emit. Four are deliberately unported (the two interactive
prompts, `test_db_connection`, `custom_psycopg2_connection`).

### Working rules binding every step (operator's standing instruction)

These govern how this migration is driven, not what it builds. They were each broken once in this session and
each broke something:

1. **One question per form.** Never batch several decisions into one call, even when they are independent and
   each answers by a click. A `clarify` call carries exactly one question, whose choices are readable on their
   own — no "option 1", no pointer to a file, a key or a paragraph above.
2. **A timeout is a wait, never an answer.** Re-issue the same question verbatim until it is answered. Do not
   re-decide whether to ask, do not narrow the choice to the part that looks like code, and never treat a
   keystroke or a silence as consent. If the eventual answer differs from what was already built, change the
   build.
3. **Never skip a decision.** No decision is closed by an argument that it was really mine; the classification
   of a decision is itself a decision for the operator when it concerns dependencies, hosts, schemas or
   anything one `git revert` cannot undo.

**Confirmed decision (operator, 2026-11-22): the schema gate keeps option 1** — `pg_dump` from the
`postgres:15` image it already pins, docker on the machine that runs the test, nothing installed on the host.
Chosen over installing `postgresql-client-15` (a manual step no install or update script performs, and one
that drifts against the server) and over a catalogue rewrite (same facts, but exact DDL text lost). Already
in the tree as merged; no code change follows from the answer.

**The schema gate's prerequisite — RESOLVED, and it was worse than a missing tool (2026-11-22, `2461a695`).**
The gate needed a `pg_dump` matching the fixture's author on `PATH`, this host had none, and it passed only
because a binary sat in `~/.hermes/cache/scratch` — pruned daily. Chasing that turned up the real defect: the
fixture had been dumped from **Postgres 16.16** while production runs the pinned **postgres:15**
(`docker-compose.yml:132`), so the port was validated against a spec generated on a version the deployment
does not run.

Both are closed by running the dumper from the image production runs — the same pin, read out of
`docker-compose.yml` rather than copied — and regenerating the fixture on 15. The comparison has no host
dependency now: verified with `command -v pg_dump` empty and the suite green at 117 binaries / 772 passed.
`docker` becomes a stated prerequisite of that one test path, which it already was of the test database.

**The finding worth keeping: nothing in the compared spec moved between 15 and 16.** 224 statements either
way, stripped comparison byte-identical. The 27-line full-file diff is three non-schema things — the version
header, the per-dump `\restrict` nonce, and 23 sequence owners that pg_dump 16 writes as `ALTER SEQUENCE`
while 15 writes as `ALTER TABLE`. So the fixture's provenance was wrong without the spec being wrong, which
is why no test could have noticed.

Lesson, recorded because it cost a false claim in a commit message: "the child said every function is
covered" is a claim. Compare the Python `def` list against the crate's `fn` list mechanically; the two
names that made me doubt the check (`resolve_username_config` → `resolve_config`, `copyfileobj` →
`copy_to_file`) were both covered, and the gap was somewhere I had not looked.

Two ordering facts that are not obvious from the sizes: `filecacher` must follow `fsobject` because it
imports `FSObject` and `LargeObject`, and S-3d must follow S-3b for the same reason through the cache.

**Divergence carried by LogService — MEASURED AND WITHDRAWN (2026-11-22).** This entry first claimed the
Rust formatter printing UTC was a behaviour change from Python's `time.localtime`, and warned that a
non-UTC host would log a different clock. Production says otherwise, so the warning was wrong:

- `ssh com-o@<prod> docker exec cms-log-service date` → `Sun Nov 22 06:42:08 UTC 2026`. The log
  container runs in UTC: nothing in `docker-compose*.yml` or the `Dockerfile` sets `TZ`, and the base
  image carries no zone configuration, so `time.localtime` is UTC there.
- The container's own current log, `/var/local/log/cms/cms/1795328852.log` line 1:
  `2026-11-22 06:27:32,291 - INFO [Log,0 Main service::run] LogService 0 up and running!` — the printed
  clock is UTC and agrees with the file's mtime, which is what the symlink listing reports.

So `FormatterSettings::UTC` reproduces the production behaviour it replaces, and no operator action is
needed. What remains true is narrower: the offset is a constructor argument with no caller that passes
one, so a deployment that ever moved a log container off UTC would drift silently. Recorded as a
limitation of the setting, not as an active divergence.


A lane is removed as soon as it is merged and its gate is green — worktree deleted, branch deleted,
`git worktree prune`. A merged lane left on disk is 1-11 GB of build artifacts holding a branch label
nothing needs, and it makes the next sweep unable to tell stale work from live work.

### 7.3 `psutil` replacement — decided: `procfs` (2026-11-22)

`ResourceService` is the one service that needs neither `cms.db` nor `cms.grading`, so it is the natural
second swap after the logger — except it samples processes through `psutil`, which has no std
equivalent. Measured surface, from `grep 'psutil\.' src/`: `virtual_memory`, `swap_memory`, `cpu_times`,
`cpu_count`, `process_iter`, and per process `cmdline`, `cpu_times`, `as_dict`, `is_running`,
`NoSuchProcess`. All of it is `/proc` on Linux.

Three candidates, from crates.io metadata rather than memory:

| | License | MSRV | Normal dependencies | Latest |
|---|---|---|---|---|
| **A. direct `/proc` with `std`** | ours | — | **none** | — |
| `procfs` 0.18.0 | MIT OR Apache-2.0 | 1.70 | `bitflags`, `procfs-core`, `rustix` | 2025-08-30 |
| `sysinfo` 0.40.4 | MIT | 1.95 | `libc`, plus optional per-platform crates | 2026-11-16 |

Toolchain satisfies both crates (`rustc 1.99.1` locally, `rust:1-bookworm` in the image), so MSRV did
not decide it. **Operator first chose A** (zero dependencies), then revised to **`sysinfo`**, on the reasoning that
"no dependency" is not the same as "more secure" — it trades a supply-chain risk for a parser we own on
attacker-influenced input (`any` process sets its own `comm` and `argv`). That reasoning was accepted.

**`sysinfo` was then measured and does not fit.** Its 0.40 API cannot produce three values the service
returns: `Cpu` exposes only `usage`, not the per-key cumulative times `ResourceService.py:325-328`
differences into `data["cpu"]`; `System` has total/available/free/used memory and swap but **no `cached`
and no `buffers`**, which `:341-345` reports; and per process it offers `accumulated_cpu_time()` only,
where `:83` stores psutil's separate user and system figures.

**Chosen: `procfs` 0.18.0** — Linux-only, which is exactly the deployment (Debian packaging under
`src/debian/`, three systemd units under `src/config/systemd/`, `ubuntu:noble` base image, and no
`darwin`/`macos`/`windows` reference anywhere in the tree). Its `CpuTime` carries all ten fields psutil
reports, `Meminfo` carries `buffers` and `cached`, and `/proc/[pid]/stat` gives the per-process split.
Cost: `bitflags`, `procfs-core`, `rustix`.

**Rejected: `sysinfo`** — measured above; it cannot produce three of the values the service returns.

**Rejected: direct `/proc` with `std`** — the operator raised it, then withdrew it for a better reason
than "fewer crates": *no dependency* is not the same as *more secure*, it trades a supply-chain risk for
a parser we own. And `/proc` is attacker-influenced input — any process sets its own `comm` (via
`prctl`, 15 characters) and its whole `argv`. The hazard that makes this concrete:
`/proc/[pid]/stat` field 2 is wrapped in parentheses and may itself contain **spaces and a `)`**, so the
only correct split is at the **last** `)`. `procfs` exists to get that right. Severity was checked
before it was used as an argument: `kill_service` does **not** kill by pid — it sends `quit` over RPC
(`ResourceService.py:441`) — so a mis-parse could not kill the wrong process; the realistic worst case
is a panic, i.e. a crashed resource monitor.

Unit note carried into the port: cpu times are clock ticks and converting them normally needs
`sysconf(_SC_CLK_TCK)`; the kernel's userspace ABI fixes USER_HZ at 100, and the service derives
percentages from **deltas** between two samples, where the constant cancels — but `resident` is reported
absolutely and must be converted to bytes.

### 7.4 `ResourceService` — split in two, and the matcher it changes (2026-11-22)

The service is 481 lines and mixes two different risk classes, so it is two epics:

1. **read-only half** — `_store_resources` (306-398), `get_resources` (402-419), `toggle_autorestart`
   (447-481), and `ProcessMatcher._is_interesting_command_line` (119-159). Samples and reports; starts
   nothing.
2. **supervision half** — `_restart_services` (211-...), `_launched_processes`, `subprocess.Popen`, and
   `kill_service` (423-445), which makes an RPC call to another service. **This one starts processes**,
   so it gets its own gate and its own negative control.

**The finding that makes this more than a transcription:** `_is_interesting_command_line` recognises a
service only as a **Python** command line — it requires `"python" in cmdline[start_index]` and then
matches `^<BIN_PATH>/cms([a-zA-Z]+)$` against the next argument. Every Rust service is a binary like
`cms-log-service`, so a faithful port would find **nothing**, and during the transition both kinds run.
The port must therefore carry the Python rule *and* add the binary rule, or the first swapped service
silently vanishes from `get_resources` — the panel would show it as not running while it serves happily.

Checked, and confined here: no other code identifies services by command line. The `cmdline` matches
elsewhere are `cmscommon/commands.pretty_print_cmdline` (formatting) and `src/setup.py:121-125` (the
Python entrypoint list, which disappears with the tree).

Exact shapes the port must reproduce, because they are not symmetric in the original:
`memory` values are **float** divisions by `B_TO_MB = 1_048_576` (line 49, 341-348), while
`resident`/`virtual` are **integer** divisions (374-375). `ram_available` is the reader's **free**
bytes, not `available` (342). Retention is `MAX_RESOURCE_SECONDS = 11 * 60` (51).

**The hazard the matcher change creates, and the reason the two halves must agree.** `_restart_services`
builds the command it spawns as `os.path.join(BIN_PATH, "cms%s" % service.name)` (`:255`) — a Python
entrypoint name such as `cmsScoringService`, while the Rust services are binaries such as
`cms-log-service`. If the spawner keeps the Python naming and the matcher learns only the binary naming,
autorestart spawns a process its own matcher cannot see, concludes the service is still down on the next
pass, and spawns again — **an unbounded spawn loop**, 5 seconds apart (`:205-209`). The two rules are
therefore one decision, and the round-trip ("a command the spawner builds is recognised by the matcher")
is the test that holds it.

Guard order in the original, all of which the port must keep (`:229-250`): skip `LogService`,
`ResourceService`, and `ProxyService` without a contest id (`:231-235`); skip when `will_restart` is
false (`:239-240`); re-find the process if the held one is gone (`:244-247`); spawn only when it is
*still* not running — the case the comment at `:216-220` explains, where the operator started a service
by hand and a second copy would duplicate it.

**Where the service's own inputs legitimately come from** (a correction to the binary brief, worth
keeping because the same mistake will recur for every service): only `[services]`-derived values belong
in `config sync` — `RESOURCE_SERVICE_ADDR`, `RESOURCE_SERVICE_COORD`, `CMS_SERVICES`. `autorestart` and
`contest_id` are **constructor arguments that never appear in `cms.toml`**
(`ResourceService.py:168-178`), and this deployment passes neither: `docker-compose.yml` starts the
container as `cmsResourceService ${RESOURCE_SERVICE_SHARD:-0}`, with no `-c`. They are therefore optional
environment inputs supplied at container-wiring time, with Python's defaults — autorestart false,
contest id empty — and a missing contest id is the **normal** case, not a failure. `bin_path` needs no
input at all: the running executable already knows its own directory.

**Operator-visible finding while wiring the container (2026-11-22): the service is started but never
queried, and in this topology it cannot see what it is supposed to sample.**

- Nothing in the panel calls it. `grep -rn 'get_resources\|toggle_autorestart' admin-panel/` returns **no
  files**; the only mentions of `ResourceService` are a documentation string
  (`ServicesSection.tsx:20`) and a name in the wiring contract's expected list
  (`service-wiring-contract.ts:17`). Port 28000 appears **only** in `docker-compose.yml` — the publish
  at `:222` and its own healthcheck at `:236`.
- `resource-service` is `privileged: true` (`docker-compose.yml:229`) but does **not** set `pid: host`;
  only `monitor` does (`:864`). A container without the host PID namespace sees only its own processes.
- The service table addresses services by **container name** (`config/cms.sample.toml`:
  `LogService = [["cms-log-service", 29000]]`), and `_find_local_services` keeps the ones whose resolved
  address equals the caller's own — which, when each service is its own container, is `ResourceService`
  alone. So `_restart_services` has nothing to supervise and a sample describes one process.

The port reproduces this faithfully rather than silently "fixing" it, because changing what the service
observes is a deployment decision, not a porting one: it needs either `pid: host` on this container or a
move to host-level metrics. Monitoring in this deployment already runs elsewhere — `config/prometheus/`,
`config/grafana/` and `monitor_targets.json.example` with `MONITOR_ENHANCED=1`. **Recorded for the
operator; not changed here.**

### 7.1 First service swap completed — the logger (2026-11-22)

`log-service` in `docker-compose.yml` now runs `cms-log-service`. This is the first W-B swap and the
template every later one follows. Commits, in order: `4baaca29` (image ships the binary),
`466b0eb3` (the container runs it).

What the swap actually required, none of it optional:

| Change | Why it is not separable |
|---|---|
| `Dockerfile` gains a `backend-build` stage | the image had no backend stage at all, only `ranking-build`, so no Rust service could ship |
| `.dockerignore` gains `target/` and `**/target/` | without it the new stage copies every worktree's build artifacts into the build context before compiling |
| `environment` gains `LOG_SERVICE_ADDR`, `LOG_DIR`, `RPC_SECRET` | no service in this compose file uses `env_file`, so values `config sync` renders are substitution-only and never reach a container; the binary would exit naming whichever it lacks |
| `command` loses the shard argument | the Rust binary reads its address from the environment; a positional shard would be silently ignored. The shard still selects the log directory via `LOG_DIR` |
| `healthcheck` pattern `cmsLogService` → `cms-log-service` | the old pattern cannot match the new process name, so the container would sit unhealthy and restart-loop while serving correctly |

Verified here: `docker compose config` exit 0; `docker build --target backend-build` exit 0 in 7.2s with
the 821,640-byte binary inside it, and running that binary with no environment exits 1 saying
`LOG_SERVICE_ADDR is unset or empty`; `bash tests/test_image_pins.sh` exit 0.

**Not verified here, and not mine to do: the deploy.** Restarting `cms-log-service` is a production
action; this work only makes the next deploy run the Rust service. The rollback is one line — put
`cmsLogService ${LOG_SERVICE_SHARD:-0}` back in `command` and the old `pgrep` pattern in
`healthcheck`.

### 7.2 Service order, corrected against the imports (2026-11-22)

The order first proposed was LogService, ScoringService, ResourceService, ProxyService, Worker,
EvaluationService — smallest file first. The imports say otherwise, and file size is the wrong
measure. Measured with `grep -E '^from cms' src/cms/service/*.py`:

| Service | Needs `cms.db` | Needs `cms.grading` | Needs the log stack | External Python modules |
|---|---|---|---|---|
| `LogService` (122) | no | no | **yes** (`cms.log`) | none |
| `ResourceService` (481) | no | no | no | **`psutil`** |
| `ScoringService` (235) | **yes** | no | no | none |
| `ProxyService` (780) | **yes** | no | no | none |
| `Worker` (197) | **yes** | **yes** | no | none |
| `EvaluationService` (1178) | **yes** | **yes** | no | none |

Only LogService and ResourceService are free of `cms.db`, and `cms.db` is S-3, which B1 blocks. Between
those two, `ResourceService` samples processes through **`psutil`** (`ResourceService.py:88-118`,
`_get_all_processes`, `_get_interesting_running_processes`) and has no std equivalent — a replacement
crate is a new dependency, which is a Tier C question. LogService reaches instead for `cms/log.py`,
whose formatter is string formatting over a mutable record and portables with `std` alone.

**Chosen: LogService first**, and the epic carries the log layer it needs rather than waiting for S-2b.
**Rejected: ResourceService first** — it is the better seam but it needs `psutil`'s replacement decided
first. **Rejected: keep the file-size order** — it would have started the largest service before the
machinery had been exercised once.



Not merged, and why: `feat/rust-S2a-crypto-core` (`1fd7f8cc`) is blocked on **B1** (the `aes`/`bcrypt`
dependency decision). `feat/rust-S4-retire-cmsranking` (`b15ebf92`) deletes `src/cmsranking`, which is
tangled with the open question of whether `src/` becomes an upstream submodule — deferred rather than
merged, because the answer decides whether that deletion is meaningful or moot.

`scripts/__check_render_parity.sh` is **not** wired into `scripts/__gates.sh` (checked: `__gates.sh:17-23`
lists six `__check_*` scripts and not this one). It boots two Docker stacks, so wiring it is a cost
decision, not an oversight to fix quietly.

### Resolved: the schema gate (2026-11-23)

Not a missing tool. The checker already takes `pg_dump` from the compose-pinned image
(`backend/cms-db/tests/support/pg_dump.rs:26-46`, `docker run --entrypoint pg_dump`); the
failure was a **server version** mismatch — I had brought the test database up on
`postgres:16-alpine` while docker-compose pins `postgres:15` (pg_dump 15.20 refuses a 16.16
server), and `dev/fixtures/cms_schema.sql` was itself dumped by 15.20.

Run the live gate against the version the deployment actually pins:

```
docker run -d --rm --name cms-schema15 -e POSTGRES_USER=cmsuser \
  -e POSTGRES_PASSWORD=… -e POSTGRES_DB=cmsdb_test -p 127.0.0.1:15444:5432 \
  --tmpfs /var/lib/postgresql/data postgres:15
CMS_DB_TEST_URL='postgres://cmsuser:…@127.0.0.1:15444/cmsdb_test' cargo test -- --test-threads=1
```

**153 targets, 933 passed, 0 failed.** The gate is not weakened: `schema_check.rs` still
compares statements against the frozen dump, and the version check that made this visible is
the reason a 16 server cannot silently pass.

### S-5e2b landed inside another writer's commit

The bridge is on the landing branch, but its merge commit is `b6a0ba5e` — subject
`refactor(stats): colour only state counts`, authored by a concurrent writer in the shared
worktree while this lane's merge was staged. Its two parents are `8e3758d2` and `52818b79`
(the lane tip), and `git diff --stat 52818b79 b6a0ba5e -- backend/` is empty, so the backend
tree is exactly this lane's and nothing of it was lost or altered. The subject does not
describe it; rewriting a shared commit is not this lane's to do, so the fact is recorded
here instead. Gate on the merged tree: 155 targets, 955 passed, 0 failed.

### S-5e3a: the execution port, and what it still does not carry

`execute::compile` and `execute::evaluate` now dispatch a typed job to the task type
its `task_type` row names, over the five variants. The lane is four commits
(`74081be8`, `ca57cee6`, `a805598b`, `3dc16236`) merged as `2aa1c228`; its own gate
was **54 targets, 267 passed, 0 failed**, and the merged-tree gate is recorded below.

The parity point that shaped it: `set_configuration_error` (`util.py:123-142`) writes
`success=false`, `text=null` and `compilation_success`/`outcome=null` on the job and
returns normally. Rust task types return `TaskError::TooFewFiles`, `MissingManager`
and `UnexpectedExecutables`; the port turns exactly those three into a failed result
and leaves every other refusal as a group failure. `text` became optional on
`Compilation` and `Evaluation` so null and an empty list are different values.

Two defects were found by review after the lane's first green gate and fixed in
`3dc16236`: `BatchAndOutput` was requiring a toolchain before it had decided whether
it compiles at all (the reference returns before `get_language` for an answer-only
compilation and for a carried or listed output-only testcase), and a failed
Communication `Verdict` was serialising `text: []` instead of `null`.

That gap is closed by S-5e3a2 below: `Stage::archive` (`stage/archive.rs:88`) is now
called by every task type that can archive, and `write_body` writes the digest map.
Strict rustdoc still fails on a pre-existing unresolved `Cache` link at
`tasktypes/mod.rs:43`, unrelated to these slices and left alone.

Merged gate: **158 targets, 973 passed, 0 failed, 2 ignored**. The two ignored are
the `TZ=Asia/Bangkok` child probes `probe_local_reading` and `probe_utc_now`, which
run only from their parent tests; no suite was skipped.

### S-5e3a2: archives are filed, and keep is a separate decision

The lane is five commits (`6aa30cdf`, `cee801c8`, `343bd578`, `70694c62`, `337aa987`),
merged as `a5e10c98`; its own gate was **57 targets, 276 passed, 0 failed**. Every
task type that closes a box now calls `Stage::archive` when `archive_sandbox` is set,
files the packed directory under its digest, and records that digest under the same
root path the sandbox list names. `write_body` writes the map as `sandbox_digests`,
including the checker box an output-only comparator creates.

Two review defects shaped the slice. A first attempt deleted 736 comment lines across
16 files and replaced module docs with one-liners; it was rejected and every comment
restored verbatim, with the hard check `git diff … | grep '^-.*//'` producing zero.
`archive_sandbox` was also being used as `keep`, so every successful archived box
stayed on disk; the reference archives and then deletes a successful box unless
`keep_sandbox` is set (`util.py:83-92`). Keep is `!success` at every close point now,
and tests cover both a removed successful box and a kept failed one.

Merge hygiene: `a5e10c98` also carries two admin-panel files from a concurrent
writer's unstaged work in the shared worktree — `status-colour-baseline.json`
(258 → 256) and `ContestTasksSection.tsx` (warning → muted). They were staged between
this session's status check and its merge, so they entered the merge commit. The
backend tree is byte-identical to lane tip `337aa987`; removing the panel files would
require rewriting a shared merge, so they are recorded here and left untouched.

Merged gate: **161 targets, 982 passed, 0 failed, 2 ignored**; fmt and clippy clean,
and the two ignored tests are the same `TZ=Asia/Bangkok` child probes.

### S-5e3b: the worker computes, the binary still has to carry it

The lane is four commits (`371c8ac4`, `e673ed69`, `ef611a01`, `a9a97851`), merged as
`187b4cf7`; its own gate was **35 passed**, `cargo metadata --locked` exit 0, and the
one-line `cms-svc` lockfile edge is the only lock change. `Runner` reads a raw body
through the grading codec, builds the task type from its parameters, runs the typed
phase over the shared `FsCache`, and writes the result back; `execute_job_group`
returns the same ordered `jobs` envelope, stamps the shard, writes the tombstone
marker as one unsuccessful job, and raises the reference's busy sentence or
`Worker failed: …` for a group refusal. `JobError::Work` carries every non-tombstone
task refusal.

Two review defects shaped it. The lockfile was restored to the base to keep the lane
worker-only, which left `cargo metadata --locked` failing; the required `cms-svc`
entry is restored and verified. `Runner` also resolved the language before the task
type decided whether it needed one, which would refuse an `OutputOnly` job that never
reads a language and an answer-only `BatchAndOutput` job; lookup is deferred, and the
unknown-name sentence is reported only when a phase returns `NoLanguage`. Tests cover
the Batch refusal plus the three output-only paths.

Not carried: the binary, host binding, environment parsing and `precache_files`. The
merge was made with `--no-commit` and the staged set inspected before committing; it
contains only `backend/Cargo.lock` and `backend/cms-worker`, so this merge did not
absorb the concurrent panel files left dirty in the shared worktree.

Merged gate: **161 targets, 1004 passed, 0 failed, 2 ignored**; fmt, clippy and
`cargo metadata --locked` all clean, and the two ignored tests are the same
`TZ=Asia/Bangkok` child probes.

### S-5e3c: the worker binary exists; the container still runs Python

The lane is four commits (`1b009b6d`, `e4468f41`, `995ea163`, `5e6c4214`), merged as
`36b9595b`; its own gate was **46 passed**, with fmt, clippy, `cargo build` and
`cargo metadata --locked` clean. `Settings` reads the worker's environment, names
every refused variable, and builds `CompilationLimits`/`TrustedLimits` in bytes and
seconds. The binary composes `Runtime`, `FsCache`, `Runner` and `Worker`, binds the
five task types, attaches `quit`, reports the bound address and maps a fatal stop to
a failure exit. The smoke test sends `echo` and `quit` over the real CRLF RPC framing.

One path defect was caught before merge: the Python shared cacher stores files under
`cache_dir/fs-cache-shared` (`filecacher.py:534,597`), not `cache_dir`. The binary
opens `Settings::shared_file_dir()`, and the join is tested.

Deployment is not switched. `docker-compose.yml` still starts `cmsWorker`, and the
worker environment does not pass `RPC_SECRET`, which the Rust binary requires; the
compose and config-sync change plus `precache_files` remain open.

Merged gate: **162 targets, 1015 passed, 0 failed, 2 ignored**; fmt, clippy, build
and `cargo metadata --locked` clean, with the same two `TZ=Asia/Bangkok` child probes.

### S-5e3d: precache files through the real FileCacher

The lane is three commits (`3f65470f`, `c759ed17`, `f996a28c`), merged as `1c54022d`;
its own gate was **53 passed**, with fmt, clippy and `cargo metadata --locked` clean.
`precache_files` takes the shared lock, loads the contest list and `enumerate_files`
with `skip_submissions` and `skip_user_tests`, rolls the transaction back, and fetches
each digest through `cms_db::FileCache` with `Backend::database` into
`cache_dir/fs-cache-shared`. A missing file is passed over; a malformed or missing
`contest_id` is refused by name; a worker without `DATABASE_URL` still serves jobs and
refuses precache rather than panicking.

The first brief routed the walk through `cms_grading::precache` over `FsCache`; that
would have fetched nothing, because `FsCache` only reads the shared directory. The
lane uses the database-backed `FileCache` and records that the synchronous walk stays
unused on this path. The contest digest set is materialised in memory, matching the
reference; `PRECACHE_BATCH` does not bound it.

Deployment remains open: the container still starts `cmsWorker`, and the worker
environment passes neither `RPC_SECRET` nor `DATABASE_URL`.

Merged gate: **162 targets, 1022 passed, 0 failed, 2 ignored**; fmt, clippy and
`cargo metadata --locked` clean, with the same two `TZ=Asia/Bangkok` child probes.

### S-5e3e: the worker deployment definition runs Rust

The lane is four commits (`af254c2e`, `71b8a4c4`, `aec8c548`, `1eca0be3`), merged as
`6bdfee9c`. The image builds and ships `cms-worker`; compose runs it instead of
`cmsWorker` and healthchecks `pgrep -x cms-worker`. The container receives
`RPC_SECRET`, `DATABASE_URL`, its published `WORKER_PORT`, the sandbox limits and one
`MAX_FILE_SIZE` assignment. Config sync renders the six sandbox limits from the
lowercase `[sandbox]` keys, strips TOML digit separators, and replaces an older
`[worker] MAX_FILE_SIZE` rather than appending a duplicate.

The variable-coverage gate grew an explicit section-scoped mapping for those six
derived env names; a missing source key fails its own warning, tested in
`tests/test_var_coverage.sh`. The gate remains red only for the seven warnings that
were already present at the lane's base: `CMS_SERVICES`, `DAST_AT_UTC`,
`DAST_MINUTES`, `DAST_TARGET`, `LOG_DIR`, `LOG_SERVICE_ADDR` and
`RESOURCE_SERVICE_ADDR`. This slice did not repair or suppress them.

No container was started or restarted. A full image build and live worker RPC,
database, isolate and healthcheck exercise remain unverified.

Merged gate: **162 targets, 1022 passed, 0 failed, 2 ignored**; fmt, clippy and
`cargo metadata --locked` clean. Config-sync tests 95/0, variable-coverage tests 7/0,
image pins 77/0, compose config 0 and shell syntax 0.

### S-5e3f: the worker honours KEEP_SANDBOX

`Runtime` gained a `keep_sandbox` flag and a `with_keep_sandbox` builder, so every
existing constructor stayed unchanged. Compilation, evaluation, two-step,
communication and checker closes now keep a box when the worker asks or the attempt
failed; `archive_sandbox` remains a separate decision, so a successful kept box can
still file its digest. The checker box keeps when there is no verdict even without
the worker flag, as the reference does. `KEEP_SANDBOX` accepts true/false and 1/0 in
any case and refuses anything else by variable name.

Seven commits, merged as `8233f065`. Lane gate: **64 targets, 335 passed, 0 failed**
(`cms-grading` 280, `cms-worker` 55), fmt, clippy and `cargo metadata --locked`
clean, zero removed comments. The negative control changed the compilation expression
back to `!success` and failed `a_successful_compilation_is_kept_only_when_the_worker_asks`
at `backend/cms-grading/tests/tasktypes.rs:175`.

Merged gate: **162 targets, 1028 passed, 0 failed, 2 ignored**; fmt, clippy and
`cargo metadata --locked` clean.

### S-6a: an outbound RPC client

`cms-svc::Client` is the caller the server half lacked: one persistent socket, one
blocking call at a time, a process-unique correlation id, and the secret sent only
when configured. A non-null `__error` becomes `Refused` with the service's text; a
response naming another request becomes `MismatchedId`; connect, write, read, frame
and decode failures stay distinct. The owning service keeps reconnection policy, so
there is no hidden retry loop. Tests run against a real `cms-svc::Host` and scripted
listeners, including wrong ids, non-string errors, unknown methods and secret
redaction.

Two commits, merged as `9a4a4cfd`. Lane gate: **13 targets, 154 passed, 0 failed**
for `cms-svc`, fmt, clippy and `cargo metadata --locked` clean, zero removed
comments.

Merged gate: **163 targets, 1046 passed, 0 failed, 2 ignored**.

### S-6b: the Checker runs Rust

`cms-svc::all_services` exposes every `CMS_SERVICES` row without the local-host
filter. `Checker::check_once` dials each peer, echoes `Coord timestamp`, keeps a
working client for the next round, and records a dead or mis-shapen peer as that
peer's failure. `cms-checker` binds `CHECKER_SERVICE_PORT` on `0.0.0.0`, serves
`echo`/`quit`, runs a round immediately and every 90 seconds stop-aware, and refuses
a missing or malformed `CMS_SERVICES` by name. Compose runs the binary with
`CMS_SERVICES` and `RPC_SECRET`; a configurable checker port reaches both the process
and the published target. The image builds and ships the binary.

Four commits, merged as `901a35af`. Lane gate: **16 targets, 177 passed, 0 failed**;
fmt, clippy and `cargo metadata --locked` clean. Checker compose 8/0, render-expose
11/0, config-sync 95/0, zero removed comments.

Merged gate: **166 targets, 1069 passed, 0 failed, 2 ignored**; fmt, clippy and
`cargo metadata --locked` clean.

### S-6c1: the score documents are pinned

`Scored::details_json` and `Scored::public_details_json` serialize the stored
documents with exactly the keys the reference writes. Sum rows carry idx, outcome,
text, time and memory; Group testcase rows additionally carry time_limit,
time_limit_was_exceeded and both feedback flags; a hidden row is only `{"idx": …}`,
and a public subtask with any hidden testcase carries no score fields. Absent
measurements serialize as null. Six exact-document tests cover both score types,
both public/private shapes and the empty arrays.

Merged as `aaa394d5`. Lane gate: **58 targets, 286 passed, 0 failed**, fmt, clippy
and `cargo metadata --locked` clean; one removed-comment scan was zero.

Merged gate: **167 targets, 1075 passed, 0 failed, 2 ignored**.

### S-6c2: the scoring core

`DatasetRecord` now carries `score_type` and the raw `score_type_parameters` text;
`DATASET_BY_ID` and the judgeable-dataset query both project them. A pure
`cms_grading::scoring::score()` takes one result, its task, evaluations and
testcases, builds the score-type input, computes the score, and returns the
`ScoreRow` with the pinned detail documents, task precision and scored timestamp.
A missing, unknown or malformed evaluation is refused by testcase; an unevaluated
result is scored zero without consulting its evaluations, matching the score types'
early return.

Three commits, merged as `9cf76eff`. Lane gate: **116 targets, 679 passed, 0 failed,
2 ignored** across `cms-db` and `cms-grading`; fmt, clippy and
`cargo metadata --locked` clean, zero removed comments.

Merged gate: **170 targets, 1088 passed, 0 failed, 2 ignored**.

### S-6c3: the scoring database boundary

`cms_db::scoring_candidates` reproduces the reference queue filter — judgeable
dataset, five score columns not all set, and either a failed compilation or an
evaluation outcome — ordered by submission timestamp and id. `read_result_bundle`
gathers the task, dataset, result, evaluations and testcases in the caller's
transaction. `write_score` executes the existing score upsert with every column
bound and replaces an existing row.

Two commits, merged as `1eb276c0`. Lane gate: **57 targets, 384 passed, 0 failed,
2 ignored** in `cms-db`; the three scoring live tests ran against PostgreSQL and
passed. fmt, clippy and `cargo metadata --locked` clean; zero removed comments.

Merged gate: **172 targets, 1091 passed, 0 failed, 2 ignored**.

### S-6c4: the scoring service library

The new `cms-scoring` crate holds a min-heap of scoring operations ordered by
submission timestamp and insertion sequence, with a set that refuses a duplicate
while it is queued. `score_candidate` opens one stamped transaction, reads the
bundle, scores, upserts and commits, rolling back on every failure. `invalidate`
selects fully scored results by `ResultFilter`, clears their five score columns in
the same transaction, commits, and returns the candidates in timestamp order. A
partially populated score is left untouched, matching the reference's scored rule.

Two commits, merged as `b6e7cd17`. Lane gate: **61 targets, 392 passed, 0 failed,
2 ignored** across `cms-scoring` and `cms-db`; the live scoring, replacement and
invalidation tests ran against PostgreSQL. fmt, clippy and `cargo metadata --locked`
clean; zero removed comments.

The daemon, RPC methods, queue threads and ProxyService notification are not in this
slice.

Merged gate: **176 targets, 1099 passed, 0 failed, 2 ignored**.

### S-6c5: the ScoringService daemon

`cms-scoring` serves `new_evaluation` and `invalidate_submission`, sweeps unscored
candidates immediately and every 347 seconds, and scores one operation at a time with
three retries before dropping it for the next sweep. A score and its dataset's active
flag come from one transaction snapshot, so proxy notification cannot disagree with
the row that was written. `PROXY_SERVICE_ADDR` enables the post-score notification; a
refused proxy call is logged and never rolls the score back. The image builds and
ships the binary, and compose runs it with `DATABASE_URL`, `RPC_SECRET`, the shard and
a configurable port, healthchecking the Rust process.

Five commits, merged as `b5216bf4`. Lane gate: **199 passed** across `cms-scoring` and
`cms-svc` with the live database; compose 9/0, config-sync 100/0; fmt, clippy and
`cargo metadata --locked` clean. Compose does not set `PROXY_SERVICE_ADDR`, so ranking
notification stays off until ProxyService is ported; the database scores are written
regardless.

Merged gate: **180 targets, 1114 passed, 0 failed, 2 ignored**, run with
`CMS_DB_TEST_URL` set; the first merged run omitted it and the ten live tests failed
by name, then passed with the variable present.

### S-6d1: the EvaluationService planner

`cms-evaluation` holds the pure half of EvaluationService. Its predicates stop at the
reference's three attempts, distinguish an absent result from a failed one, and only
evaluate a submission after a successful compilation below the evaluation limit. The
planner reuses `cms_proto::Operation` and its priority levels: active first attempts are
high (compilation) or medium (evaluation), later attempts drop one level, and anything
on an inactive dataset is extra low. Submission evaluations list only testcases with no
evaluation row, in input order; user tests compile once and then evaluate once. No
database call is made.

Two commits, merged as `2b328100`. The child stopped after a failing user-test test;
the missing evaluation branch was completed here, and my mutation removing the
evaluation exclusion failed `submission_evaluations_exclude_completed_testcases_in_input_order`
at `backend/cms-evaluation/src/plan/tests/submission.rs:154`, restored byte-identically.
Lane gate **39 passed**; merged gate **182 targets, 1153 passed, 0 failed, 2 ignored**.

### S-6d2: the EvaluationService contest sweep

`cms-db::evaluation` adds four reads: unfinished compilations and unevaluated
testcases for submissions and for user tests, each optionally limited to one
contest through the participation. A dataset is judgeable when it is its task's
active dataset or `autojudge`; the retry ceiling is a parameter so the query and
the planner share one rule. `cms-evaluation::contest_operations` turns those rows
into `PlannedOperation`s, reusing the planner's new `compilation_priority` and
`evaluation_priority` helpers, and sorts by timestamp, object, dataset and
testcase codename. Two commits, merged as `a5920ce6`.

The child stalled without issuing a tool call; the slice was built in the lane
instead. The negative control removing `e.id IS NULL` failed
`contest_operations_returns_the_exact_submission_and_user_test_work` and the
predicate was restored byte-identically. Lane gate **428 passed** for
`cms-db` + `cms-evaluation`; the first merged run omitted `CMS_DB_TEST_URL` and
13 live tests failed by name, then the merged gate passed with it set:
**174 targets, 1157 passed, 0 failed, 2 ignored**.

### S-6d3a: the EvaluationService queue

`cms-evaluation::queue` orders by priority, then the object's timestamp, then
insertion. A duplicate is refused while the same operation waits, while the same
object on another dataset stays distinct. `status()` hides the testcase codename,
keeps the earliest timestamp of the group and counts its multiplicity, which is
the shape `queue_status` returns. Commit `b5bb73a7`; unit tests cover priority,
timestamp, duplicate and grouping.

### S-6d3b: the EvaluationService RPC context

`Evaluation` owns the session, the runtime handle and the shared queue. The four
candidate reads take an optional object id, so `new_submission` and
`new_user_test` read only the named object rather than sweeping the contest.
`queue_status` emits the reference's `item`/`priority`/`timestamp` rows.
`workers_status` is the reference's empty map until the worker pool slice.
Commit `67569040`; the negative control removing the object predicate failed
`by_id_reads_return_only_the_named_object` and was restored byte-identically.
Merged gate after both steps: **174 targets, 1162 passed, 0 failed, 2 ignored**.

### S-6d3c: automatic managers

`TaskType::auto_managers` returns an owned list from the closed enum: empty for
Batch, BatchAndOutput, OutputOnly and TwoSteps, and the existing `manager` name
for Communication. The Communication constant is visible to its parent and
reused by the registry, so the name has one definition. Lane commit
`e74156dd`, merged as `39490ba3`. The negative control making Communication empty
failed `automatic_managers_are_exact_for_all_five_kinds` with left `[]` and right
`["manager"]`, then passed after byte-identical restoration. Lane gate **299
passed** for `cms-grading`; merged gate **174 targets, 1163 passed, 0 failed, 2
ignored**.

### S-6d3d: dataset task-type parameters

`DatasetRecord` now carries `task_type_parameters` as raw `jsonb::text`, and both
`DATASET_BY_ID` and `JUDGEABLE_DATASETS` project it. The row mapping takes a
`DatasetRow` bundle, avoiding an eight-argument function and any lint suppression.
A live test reads the database's own `::text` rendering as an oracle and proves
both paths equal it, without pinning a PostgreSQL version's JSON formatting. Lane
commit `a243639f`, merged as `226e6e23`; the NULL-projection control failed the
named live read and passed after byte-identical restoration. Lane gate **734
passed** for `cms-db` + `cms-grading` + `cms-evaluation`; merged gate **175 targets,
1165 passed, 0 failed, 2 ignored**.

### S-6d3e: submission job inputs

`cms-db::submission_inputs` loads one submission, its dataset, testcases,
managers, uploaded files, optional result, result executables and contest
languages on a caller-owned connection. Missing rows return `Ok(None)`; a dataset
of another task is the existing named refusal, and a failed read is never an
absent input. Named-file maps are ordered. Lane commit `7f1d9634`, merged as
`d4bf98eb`. The manager-read and contest-language controls each failed named live
tests and passed after byte-identical restoration. Lane gate **740 passed** for
`cms-db` + `cms-grading` + `cms-evaluation`; merged gate **176 targets, 1171 passed,
0 failed, 2 ignored**.

### S-6d3f: job body export

`cms-grading::job::export` writes the exact worker body of a compilation or
evaluation that has not run: the pinned 20- and 27-key sets, the five operation
fields, digest maps, evaluation input/output/limits, and the reference's
worker-filled defaults. `wire::put` is the only key writer, shared by both
modules. Lane commit `32f69289`, merged as `496b3050`; the key-set control failed
`compilation_body_has_exactly_the_pinned_key_set` and passed after byte-identical
restoration. Lane gate **306 passed** for `cms-grading`; merged gate **177 targets,
1178 passed, 0 failed, 2 ignored**.

### S-6d3g: submission job builder

`cms-evaluation::submission_job` parses the dataset's raw task-type parameters
once, reshapes a `SubmissionInputs` into the `cms-grading` Dataset and Submission,
and dispatches Compilation and Evaluation to their constructors; a user-test kind
is refused before any constructor. Contest languages decide multithreading, and
the language descriptor is looked up only when present. Lane commit `af801812`,
merged as `3f7de592`; the wrong-task-type control failed
`compilation_body_writes_the_exact_compilation_shape` and passed after byte-identical
restoration. Lane gate **358 passed** for `cms-evaluation` + `cms-grading`; merged
gate **178 targets, 1184 passed, 0 failed, 2 ignored**.

### S-6d3h: worker output parser

`cms-evaluation::worker_output` reads the result keys of a returned body through
`JobKey`, keeps null distinct from an empty list or empty `plus`, preserves the
outcome string, and refuses a wrong JSON type, a non-object `plus`, a missing
`success`, or an invalid `user_output` digest by name. Lane commit `c081aa23`,
merged as `08d4256c`; the wrong-type and bad-digest controls each failed named
tests and passed after byte-identical restoration. Lane gate **62 passed** for
`cms-evaluation`; merged gate **179 targets, 1194 passed, 0 failed, 2 ignored**.

### S-6d3k: worker dispatcher

`WorkerDispatcher` keeps one lazily opened `cms_svc::Client` per shard address,
sends `execute_job_group` once, parses the reply as `JobGroup`, and refuses a
different job count. A transport or refused call drops that shard's client so the
next call reconnects; retry and backoff remain the caller's decision. Lane commit
`69d8a79d`, merged as `c35fefe7`; the disabled-count-check control failed
`a_short_reply_is_a_count_mismatch` and passed after byte-identical restoration.
Lane gate **67 passed** for `cms-evaluation`; merged gate **181 targets, 1200
passed, 0 failed, 2 ignored**.

The daemon is not deployable yet: the object-commit transaction, service loop,
result grouping/completion, user-test inputs/builders, the binary and the compose
entrypoint remain.

### S-6d3i: the evaluations row set

`evaluations.text`, `evaluation_sandbox_paths` and `evaluation_sandbox_digests`
are `character varying[]` (`dev/fixtures/cms_schema.sql:448-461`), so the pinned
`SELECT * FROM unnest(...)` could not write them: `unnest` yields one scalar per
row and PostgreSQL refuses the insert — `42804`, `column "text" is of type
character varying[] but expression is of type character varying`, reproduced on
15.19. `EvaluationRow` already held one list per column; the statement was the
defect, and `tests/writes_statements.rs` only read the SQL as text, which is why
no run caught it.

The row set now binds those three columns as `text[]` of PostgreSQL array
literals and casts each element back with `::varchar[]`. The literal encoder is
the only hand-written piece and escapes `"` and `\`. Three methods survived the
hard requirements — `COPY` through `copy_in_raw`, `jsonb_to_recordset`, and this
one; all are one revert and none adds a dependency, and the literal form keeps
the shipped twelve bound arrays and the single statement, so it is the smallest
final state.

Lane commit `2ab37bd3`, merged as `0cc770fd`. The live test seeds the frozen
schema in a scratch database, writes rows whose arrays differ in length, and
asserts element order and `NULL` versus empty on read-back. Lane gate **62
targets, 396 passed, 0 failed, 2 ignored**. Parent's own mutation removing one
`::varchar[]` cast failed `one_object_rows_round_trip_their_per_row_arrays` with
`42804`, exit 101, restored byte-identically. Merged gate **190 targets, 1195
passed, 0 failed, 2 ignored**.

### S-6d3j: the object commit step

`group_by_object` merges every operation on one object and `seal` refuses a batch
that declares no audit row; `commit` now writes the result row, the executable
set, the evaluations and the score on one `sqlx::Transaction`. Each evaluation
row runs inside its own savepoint, which reproduces the reference's
`begin_nested` and its swallowed `IntegrityError`
(`src/cms/service/EvaluationService.py:702-719`). After the writes, an Evaluation
group stamps `evaluation_outcome = 'ok'` only when the stored evaluation count
equals the dataset's testcase count.

The first attempt wrote audit rows here, with a six-column INSERT on the CMS
connection. That is a security regression: no trigger fills `entry_hash` — the
writer computes and chains it in application code
(`admin-panel/src/lib/audit.ts:166-199`) — so every stored row would have been
unchained and indistinguishable from a tampered one. The rows are now handed back
to the caller, which appends them through that writer. Fixing it surfaced a
second defect: `seal` refuses a batch with no audit row, so a commit that refused
one carrying them left `group_by_object` → `commit` uncallable; the receipt form
is the contract that satisfies both.

Commits `3f16f4fb`, `3ff6fc66`, `f82d931b`, merged as `0e9fbddf`. Live tests seed
the frozen schema and assert: two of two testcases complete the result, one of
two leaves it NULL, a duplicate row inside the batch does not abort it, and the
batch's audit rows come back with nothing written to `audit_log`. Parent's own
mutation returning an empty receipt failed `a_batch_hands_its_audit_rows_back`,
exit 101, restored byte-identically. Lane gate **63 targets, 400 passed, 0
failed, 2 ignored**. Merged gate **192 targets, 1204 passed, 0 failed, 2
ignored**.

### S-6d3l: submission runner

`run_submission` composes the existing submission builder, per-shard dispatcher
and output parser: it builds exactly one body, sends it once, then reads every
returned body in order. It does not read or write the database, retry, or group
results. The valid submission fixture moved to one shared test-support file so
the builder and runner cannot drift. Lane commit `31dc9e61`, merged as
`15f00296`; the ignored-return control failed
`a_compilation_is_built_dispatched_and_parsed_into_one_output` with zero outputs
and passed after byte-identical restoration. Lane gate **73 passed** for
`cms-evaluation`; combined merged gate with S-6d3j **183 targets, 1210 passed, 0
failed, 2 ignored**.

The daemon is not deployable yet: the column-complete result read, converting
`WorkerOutput` into the commit's `ObjectWrite`, audit receipt chaining, service
loop, user-test inputs/builders, the binary and the compose entrypoint remain.

### S-6d3m: executable set replacement

`ObjectBatch::commit` now runs the existing crate-root `DELETE_EXECUTABLES`
statement inside the transaction for every Compilation group before inserting
its executable set, even when that set is empty. Evaluation groups leave the set
alone. Lane `572e3bc5`, merged `604b1697`; the disabled-delete control failed
`a_recompilation_replaces_the_executable_set` with two rows instead of one and
passed after byte-identical restoration. Lane gate **403 passed** for `cms-db`;
merged gate **183 targets, 1213 passed, 0 failed, 2 ignored**.

### S-6d3n: complete result read

`SubmissionResult` now carries `compilation_text`, stdout/stderr, CPU and wall
time, memory, shard and both sandbox arrays in addition to its outcomes, tries
and score columns. Both `result_by_id` and `get_submission_results` project and
map the full row, so an evaluation can preserve the compilation record and a
recompilation can clear it. Every Rust `submission_results` test fixture carries
the same nine columns; the judging fixture uses connection-local temp tables,
so it neither migrates stale tables nor races parallel tests. Lane tip
`2262f4da`, merged `10608148`. Mapping `compilation_text` to an empty vector
failed the named live read; removing the child-table reset failed the named FK
test; both were restored byte-identically. Final merged gate **184 targets, 1216
passed, 0 failed, 2 ignored**.

The unrelated `commit_live` fixed-database-name race under default-parallel
runs remains untouched; the accepted gate is serial. The daemon still needs the
`WorkerOutput`-to-`ObjectWrite` mapping, audit receipt handling, service loop,
user-test inputs/builders, binary and compose entrypoint.

### S-6d3o (landed): invalidate evaluations and score on compilation commit

A Compilation group now deletes the old executable set and evaluations, then clears all five score
fields unconditionally while leaving `scored_at` untouched. `CLEAR_SCORE_FOR_COMPILATION` lives in
`backend/cms-db/src/writes/statements.rs`; the scored()-predicated scoring invalidation helper stays
separate because it answers a different question. Lane tip `cdbed520`, merged `0a08040c`.

Parent evidence: `cargo fmt --check` and `cargo clippy -p cms-db -- -D warnings` exit 0; the new live
target passes 2/2, the existing commit target 7/7, and the full serial `cms-db` suite passes. Removing
the evaluation delete, the score clear, or the `scored_at` preservation each fails a named case; putting
the scored() predicate back fails the partial-score case. The new test target keeps `commit_live.rs`
at 249 code lines. Python stays until the daemon/compose-swap slice.

### S-6d3p-map (planned, unblocked): pure operation-to-write mapping

Scope: map a parsed `WorkerOutput`, its `cms_proto::Operation` and the matching `SubmissionInputs`
into one `ObjectWrite` per operation; no audit writer, no mock and no new dependency
(`backend/cms-evaluation/src/result.rs:48`, `backend/cms-proto/src/jobs/operation.rs:82-84`,
`backend/cms-db/src/judging.rs:36`).

Measurement on 2026-11-27 found two missing policies before any code was written. **D-017-5:** the
mapper creates audit-row data, not a writer: `actor_id=None`; the result uses
`submissionresult:create` when no prior result exists and `submissionresult:update` otherwise; each
new evaluation and executable uses `evaluation:create` and `executable:create`; entities are the
table names, ids are slash-separated composite keys, only the result carries a `before` state, and
the reason is `judging commit`. These verbs come from the worker-reserved permissions at
`admin-panel/src/lib/permission-registry.ts:182-189`; the existing batch fixture supplies the id and
reason convention at `backend/cms-db/tests/writes_batch.rs:97-107`. **D-017-6:** `WorkerOutput` gains
`plus.tombstone`; a failed evaluation with that flag and an existing `Digest::TOMBSTONE` executable
maps to a compilation-invalidation `ObjectWrite`, matching
`src/cms/service/EvaluationService.py:746-762`. Requeueing stays in the later service slice, so the
mapper remains pure; a tombstone flag without an existing tombstone executable is a named no-write
result rather than a retry.

Likely paths: `backend/cms-evaluation/src/{result,runner,service}.rs`,
`backend/cms-db/src/writes/{batch,shapes}.rs`, `backend/cms-evaluation/tests/`,
`backend/cms-db/tests/writes_statements.rs`.
Done when: a returned body maps to the exact `ResultRow`, `EvaluationRow` and `ExecutableRow`
values, translating the operation's testcase codename to its id the way
`src/cms/grading/Job.py:628,672` does; a compilation carries `score: None`, which skips `upsert_score`
(`backend/cms-db/src/writes/commit.rs:83-85`) whose SQL overwrites `scored_at` unconditionally
(`backend/cms-db/src/writes/statements.rs:58-65`); and `group_by_object`'s key gains
`archive_sandbox` (`backend/cms-db/src/writes/batch.rs:219,228`), matching the reference's four-part
key at `src/cms/service/EvaluationService.py:605-611`. Tests also pin the audit-row recipe and the
tombstone invalidation mapping. Controls dropping the codename mapping, the `None` score, the fourth
key, an audit row or the tombstone branch each fail a named test, then are restored byte-identically.
Perspectives touched: P-06 (RPC reply shape), P-10 (numeric semantics), P-12 (batch equals
single-row path); P-43 `n/a — deletion belongs to the later daemon/compose-swap slice`.
Deletion status: capability slice; `src/cms/service/EvaluationService.py` stays and is deleted only
by the later daemon/compose-swap slice.

### S-6d3p-chain (approved A): audit receipt chaining

Scope: append the `AuditRow`s the commit hands back (`backend/cms-db/src/writes/commit.rs:70-71`) to
the audit store with a computed hash chained to the previous row. No chained Rust writer exists:
`backend/cms-audit/src/lib.rs:87-110` inserts caller-supplied `entry_hash`/`prev_hash` only, and
`grep -rn 'sha2::' backend --include='*.rs'` finds no hashing call; the reference chain is
`admin-panel/src/lib/audit.ts:186-222`.

The operator approved **A** on 2026-11-27: a Rust SHA-256 chain in `cms-audit`, direct `sha2` 0.11,
audit-store writer credentials and verified TLS (`backend/cms-audit/src/lib.rs:39-72`). The panel
HTTP surface was rejected because one Rust process must own every database write; a dedicated
sidecar was rejected because it adds a permanent service and hop; insert-only remains rejected
because unchained rows cannot be distinguished from tampered ones.

Likely paths: `backend/Cargo.toml`, `backend/Cargo.lock`, `backend/cms-audit/**`,
`backend/cms-evaluation/src/service.rs`, `config.toml.example`, `scripts/__config_sync.sh`,
`docker-compose.yml`, and related tests.
Done when: the writer canonicalises the TypeScript row payload byte-for-byte, computes SHA-256 over
`previousHash|canonicalPayload`, serialises concurrent appends, and a live store test confirms the
writer role can insert but not rewrite. An unchained or dropped row must fail a named test.
Perspectives touched: P-32 (append-only audit written before the change commits), P-35 (dependency
supply chain), P-48 (the choice and its rejected alternatives recorded); P-43 `n/a — deletion belongs
to the later daemon/compose-swap slice`.
Deletion status: capability slice; `src/cms/service/EvaluationService.py` stays and is deleted only
by the later daemon/compose-swap slice.

### S-6d3q (landed): user-test inputs and builders

`cms_db::user_test_inputs` reads one user test, its dataset, dataset and user-test managers, uploaded
files, result executables and contest languages. `cms_evaluation::user_test_job` reuses
`CompilationJob::from_user_test` and `EvaluationJob::from_user_test`; it does not duplicate their
validation. A missing user test or dataset, a malformed digest, or a dataset owned by another task is
refused by name (`src/cms/db/usertest.py:123`). Lane tip `6b39d9e4`, merged `a9e80159`.

Parent evidence: `cargo fmt --check` and `cargo clippy -p cms-db -p cms-evaluation -- -D warnings`
exit 0; the live input target passes 6/6, the builder target 8/8, and both full serial suites pass.
Wrong auto-manager, missing language and wrong input-digest controls each failed a named builder test
and were restored byte-identically. New code files stay below 250 code lines and functions at or below
40 lines. Python stays until the daemon/compose-swap slice.

### S-6d4 (landed 2026-11-27)

The four capability slices before this one left the service library-complete but not deployable. The
daemon closed that: a user-test write path in `cms-db/src/writes/`, the dispatch/write loop with the
reference's end-of-operation effects, the 117-second sweeper (`EvaluationService.py:310`), the
`new_evaluation` call toward ScoringService (`:805,826,857`), the `invalidate_submission` RPC the panel
already sends, and the binary.

Landed as, in order: `02720964` the daemon (lane `feat/rust-S6d4-daemon`, library half), `6b113afa` the
superseded-result guard (B1), `8cf56448` the Dockerfile build + compose entrypoint swap, `35083c54` the
Python deletion, `2d35d56f` the worker reply deadline the deletion made necessary.

Done conditions met, each with evidence: the binary serves `new_submission`, `new_user_test`,
`queue_status`, `workers_status` and `invalidate_submission` (`tests/binary/serving.rs`); one submission
operation runs from read to committed write against live PostgreSQL with a scripted dispatcher
(`tests/operation_live`); the four end-of-operation branches are pinned and each negative control was
seen red then restored byte-identically; workspace gate 208 targets / 1,301 passed; seven repo gates
green.

### S-6d4 deletion inventory — all blockers closed

| Blocker | Resolution |
|---|---|
| `invalidate_submission` had no Rust method | `cms-evaluation/src/service/invalidate.rs`, wired into `Evaluation::methods()`; the panel's `evaluation-rpc.ts:31-55` call now reaches it |
| `enable_worker` / `disable_worker` authorised, no caller | dead rows; removed from `rpc_authorization.py` rather than ported |
| `MAX_COMPILATION_TRIES` / `MAX_EVALUATION_TRIES` imported by the admin | repointed at `cms.service.esoperations`, which already owns them as module constants — the value is not copied a third time |
| Compose entrypoint and healthcheck named the Python binary | `docker-compose.yml` runs `cms-evaluation` and healthchecks `pgrep -f cms-evaluation`; `scripts/__config_sync.sh:1189` emits the same name |
| Two Python services dial it by `ServiceCoord` | unchanged and correct: they dial the service on port 25000, which the Rust binary now answers |

`src/cms/service/EvaluationService.py` (1,178 lines), `src/cms/service/workerpool.py` (497) and
`src/scripts/cmsEvaluationService` (53) are deleted; `src/setup.py` no longer installs the entrypoint.

One gap the deletion exposed and the swap would have shipped: `workerpool.check_timeouts` disabled a
worker silent for 600 s, and the Rust client had no reply deadline, so a hung worker would have blocked
`call()` for ever. `cms-svc` now sets `READ_TIMEOUT` (600 s, the reference value) as a socket read
deadline, with a test that waits 200 ms with it and 3.0 s without it (`2d35d56f`).

A second defect the parent gate found and the lane never ran into: the live suites only passed under
`--test-threads=1`. At cargo's default every test in a target runs concurrently, and each did
`DROP`/`CREATE` on one fixed database or schema name, so the second died on the catalogue's unique
index — 10 failures out of 208 targets. Each fixture now takes a name built from the process id and a
counter, returned with its connections so cleanup drops its own; restoring a fixed name reproduces the
duplicate-key failure (`79ef5753`). The honest gate is the parallel one: 208 targets / 1,301 passed.

The audit-store credentials note stands: `CMS_AUDIT_*` become live once `cms-audit` gains a consumer.

### S-6d4 review findings (2026-11-27)

The lane's library half is landed on `feat/rust-S6d4-daemon`. Two findings from the parent review, in
severity order:

**B1 — a stale worker result could overwrite a fresh invalidation (fixed, `6b113afa`).** The
reference marks in-flight operations to ignore when it invalidates: `workerpool.py:329-341` records
them per shard, `release_worker` hands the list back (`:286-288`), and `EvaluationService.py:582-585`
drops a result whose operation is on that list instead of caching it. The lane as handed over had no
equivalent: the queue held only waiting work, `dequeue` in the invalidation path could remove only
operations still queued, and the worker committed whatever a dispatch returned. An
`invalidate_submission` landing mid-operation therefore let that operation's write commit over the
invalidated rows.

Fixed by the reference's own mechanism, chosen on evidence rather than preference. A pop claims the
operation; `remove_matching` marks a claimed operation it names as superseded; the worker releases the
claim immediately before committing and returns without committing an unwanted result, which drops
that write transaction entirely. The two rejected candidates: a generation column on
`submission_results` guards a cross-process race that cannot occur here, because the service runs as
one container on one shard (`docker-compose.yml:325-362`), and it needs a migration the other two do
not; keying on the stored try counters fails when a retry bumps a counter for its own reason.

Evidence: `backend/cms-evaluation/src/queue.rs` three new unit tests (a superseded claim reports its
result unwanted, an unrelated invalidation keeps it, a second release reports nothing), both negative
controls red then restored byte-identically — deleting the `ignored` extension and forcing `release`
to answer `true` each failed exactly those assertions — and the workspace gate at 208 targets / 1,299
passed.

**B2 — `enable_worker` / `disable_worker` are authorised but uncalled.** `rpc_authorization.py:43-44`
lists both; no Python handler and no panel code calls them. They are dead authorisation rows, so the
deletion step removes the rows rather than porting methods nothing calls.

### S-8a: the write surface Decision A needs

The operator chose A on 2026-11-25: the panel keeps its UI and calls a Rust write
API; the Python admin's 75 routes and 22 templates are deleted. Before a route
exists, the surface is measured in `dev/migration/API-SURFACE.md`:

| Measure | Count | How it was counted |
|---|---|---|
| Panel action files | 55 | files whose first line is the `'use server'` directive |
| Server actions in them | **239** | `export async function` in those files; `PHASE0-INVENTORY.md`'s 147 counted a narrower set |
| Actions that write | 132 | 239 − 107 reads |
| Python mutating handlers | 55 | `def post`/`def delete` across the 11 admin handler modules — matches the earlier claim |
| Collapsed database-write operations | **62** | one route each, both UIs merged into one row |
| Host-access operations, not API work | 12 | docker/filesystem/ssh; the panel or `tools/cms-tui` keeps them |
| Read-only actions | 107 | appendix, kept out of the route count |

Three rows the document could not settle, left as design questions rather than
guessed into a route:

- **activate / switch contest** (`admin-panel/src/app/actions/contests.ts:75`)
  writes `contests.is_active` and also `config.toml`; Python has no equivalent
  route, so the collapse has nothing to compare against.
- **recalculate / rejudge** (`submissions.ts:293,537,574`) deletes `evaluations`
  and `submission_results` rows *and* fires RPC to the EvaluationService: one
  route owning both a transaction and an out-of-process effect.
- **service / wiring / exposure registry** (`serviceWiring.ts:75-183`) writes the
  registry tables and calls `runConfigSync()`, touching the host from a database
  action.

Documentation only: no code, no gate — the merge adds one markdown file.

### S-6e0 — the ranking-projection prerequisite (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `d79aec55` from `feat/rust-proxy-projection`, cut from
`feat/rust-trunk-reconcile` @ `eb242223`. The board had named `6b23384f` because its metadata predated
the correction; S6e0 carries the real base.
The slice replaces `src/cms/service/ranking_projection.py` (205 lines) and
`ProxyService.write_projection` (`src/cms/service/ProxyService.py:75-116`) as a **library only**: no
daemon, RPC, HTTP, compose, Dockerfile, config or Python deletion is part of it. Python still owns
the live push until the daemon slice switches over.

Shape: a closed `RankingResource` with exactly the seven production resources; one `SPECS` table
owns columns, required fields, owner scope and conflict target; `project_row` maps a `JsonValue`
payload into typed binds with `order` → `display_order`, typed SQL NULL for absent optionals and a
jsonb `Json` bind for the two JSON columns; seven static upserts quote `begin`, `end` and `user`,
exclude their conflict columns from the assignment list and refresh `updated_at`; only tasks and
hidden plan a sorted, scoped prune, including an empty payload with an explicit owner. `write_projection`
executes all batches in `BTreeMap` key order and all prunes in one transaction, rolling the whole push
back on a mapping or database error.

Selection (Tier B): `sqlx::types::JsonValue` and `Json` were chosen because `sqlx` already carries the
`json` feature and `cms-db` needs no new manifest edge; adding `serde_json` to `cms-db` was rejected as
a new dependency, and binding JSON as raw text was rejected because it loses the jsonb type and the
explicit `CAST(... AS jsonb)` the reference uses.

Gate evidence, all run from `backend/`:

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-db --all-targets -- -D warnings` | rc 0 |
| `cargo test -p cms-db --test ranking_projection --test ranking_projection_sql` | rc 0; 13 + 16 passed |
| `CMS_DB_TEST_URL=<scratch name containing test> cargo test -p cms-db --test ranking_projection_live` | rc 0; 9 passed (6 live + 3 classifier), twice against the same server; host and port are free |
| `env -u CMS_DB_TEST_URL -u DATABASE_URL cargo test -p cms-db --test ranking_projection_live` | rc 101; 6 failed with the named `CMS_DB_TEST_URL` precondition |
| `CMS_DB_TEST_URL='' cargo test -p cms-db --test ranking_projection_live` | rc 101; 6 failed with the same named precondition |
| `env -u CMS_DB_TEST_URL DATABASE_URL=<scratch> cargo test -p cms-db --test ranking_projection_live` | rc 101; 6 failed — `DATABASE_URL` is never consulted |
| `CMS_DB_TEST_URL=<same server>/cmsdb_evaluate cargo test -p cms-db --test ranking_projection_live` | rc 101; 6 failed with `database "cmsdb_evaluate" is not scratch` before any connection |
| `CMS_DB_TEST_URL=… cargo test -p cms-db --no-fail-fast -- --test-threads=1` | rc 101; 69 targets / 456 passed, 2 ignored, 1 failed: `schema_live` compared pg_dump 15.20 with server 16.16 |
| `CMS_DB_TEST_URL=… cargo test -p cms-db --no-fail-fast -- --test-threads=1 --skip the_created_schema_matches_the_frozen_dump` | rc 0; 456 passed, 2 ignored, 1 filtered |
| `CMS_DB_TEST_URL=<PG15>/baseline_test cargo test -p cms-db --test schema_live` | rc 0; 1 passed, proving the frozen schema on the pinned major version |

Review fix (same slice): `tests/support/ranking_projection.rs::require_scratch_url` parses the value of
`CMS_DB_TEST_URL` with `sqlx::postgres::PgConnectOptions::from_str` — already available in `cms-db`,
so no dependency was added — and reads only its database component. The acceptance rule is the
project's existing one at `tests/schema_live.rs:26-37`: the name contains `test` (ASCII
case-insensitive), which admits `cmsdb_test` and per-lane names such as `cmsdb_test_02` and refuses
production names such as `cmsdb_evaluate`. Host, port and socket path are never pinned. Missing,
empty and malformed URLs fail by name before connecting; `DATABASE_URL` is never read. Three
`#[cfg(test)]` cases inside the support module cover acceptance, a production name and an empty URL
without opening a connection; they ran under the live target because that is the only target that
uses the rest of the fixture.

Negative control: `ON CONFLICT (key, contest_id)` in `UPSERT_HIDDEN` was changed to `ON CONFLICT (key)`;
grep proved mutant present 1 / original 0, and `the_hidden_upsert_conflicts_on_the_key_and_the_contest`
failed 15 passed / 1 failed rc 101 with the exact left/right SQL strings. The file was restored from
a byte copy; its sha256 before and after is `d8183fb87f8bb479b00d16c4a3b80736ed75720cf696e51f135fa155763a8a9d`,
and both unit targets plus the live target passed again.

Parent negative control: `scopes.extend_from_slice(explicit)` in `prune.rs` was replaced with a comment,
which compiled and failed `an_empty_push_prunes_the_tombstone_of_the_owner_it_names` rc 101. The exact
line was restored, `git diff --exit-code` on the file returned 0, and the owning test passed again.

Remaining limitation: the live gate needs a reachable PostgreSQL server whose name in
`CMS_DB_TEST_URL` contains `test`; host and port are whatever the isolated lane uses. A missing,
empty or production-like URL is a named failure before any connection, never a skip. The serial
suite's only failure on the PG16 scratch server is the test image's pg_dump version; the same schema
test passes on the existing PG15 server, and the remaining 456 tests pass with that one test isolated.
No code failure remains from this slice.

### S-6e1 — the proxy identifier primitive (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `3a5b04cf` from `feat/rust-proxy-identifier`, cut from
`feat/rust-trunk-reconcile` @ `f8a67aa0`. The board had named `0a1de201` because its metadata predated
the cut; S6e1 carries the real base. Scope ends before snapshot reads, RPC, daemon, compose,
Dockerfile, config or Python deletion.

Parity rule: `encode_ranking_id` preserves a character exactly when
`char::is_ascii_alphanumeric` accepts it; every other Unicode scalar becomes `_` plus its
lowercase unpadded hexadecimal code point (`{:x}`), with no normalization, percent encoding
or URL handling. The oracle is `src/cms/service/ProxyService.py:59-72`. Its docstring claims
`A-Za-z0-9_.`, but the loop encodes `_` (`_5f`) and `.` (`_2e`) too; the loop was treated as
the specification and the docstring was not changed.

Correction to the slice brief: the listed `a_b.c-d e -> a_5fb_2ec_2d_20e` drops the literal
`d` that follows `-`'s `_2d`. Executing the Python source under Python 3 prints
`a_5fb_2ec_2dd_20e`, which is the pinned expectation; every other listed example matched the
source unchanged. The test module records the correction in its documentation.

Selection (Tier B): writing hex into the preallocated `String` through `std::fmt::Write` was
chosen over a per-scalar `format!` (one extra allocation per character) and a manual nibble
table (more code for identical lowercase digits). No dependency was added.

Gate evidence, all run from `backend/`:

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 (baseline rc 0 before the slice) |
| `cargo clippy -p cms-db --all-targets -- -D warnings` | rc 0 |
| `cargo test -p cms-db --test ranking_projection_identifier` | rc 0; 4 passed |
| `cargo test -p cms-db --test ranking_projection --test ranking_projection_sql` | rc 0; 13 + 16 passed |

Negative control 1: `is_ascii_alphanumeric()` was changed to `is_alphanumeric()`, which compiled;
the target returned rc 101 with 1 passed / 3 failed —
`pinned_examples_match_the_python_source`, `output_uses_only_ascii_alphanumeric_and_underscore`
and `non_ascii_alphanumerics_are_encoded_not_passed_through`, the last two showing `"é"` where
`"_e9"` was expected.

Negative control 2: `{:x}` was changed to `{:X}`, which compiled; the target returned rc 101
with 2 passed / 2 failed — `pinned_examples_match_the_python_source` (`"a_5Fb_2Ec_2Dd_20e"`
against `"a_5fb_2ec_2dd_20e"`) and `non_ascii_alphanumerics_are_encoded_not_passed_through`
(`"_E9"` against `"_e9"`). Both mutations were restored from a byte copy; `cmp -s` returned 0 and
sha256 before and after is
`66efdd59c182dd1571e89793011cfc9a86b5f4d502caf59522007715674be7cb`. All four gates returned
rc 0 again after restoration.

Parent negative control 3: the escape prefix `encoded.push('_')` was changed to `encoded.push('-')`;
the target compiled and returned rc 101 with 1 passed / 3 failed, showing `a-5fb-2ec-2dd-20e`
against `a_5fb_2ec_2dd_20e` and `-e9` against `_e9`. The exact line was restored,
`git diff --exit-code` on the file returned 0, and all four tests passed again.

Complexity measured on the touched Rust files: `identifier.rs` 13 code lines and a 13-line
longest function; the new test 101 code lines and a 14-line longest function; one-line inline
comment maximum; no added lint suppression. Remaining limitation: the tests pin Python's
recorded outputs rather than spawning Python at test time, and no snapshot read or daemon
consumes the primitive yet.

### S-6e2 — the proxy contest snapshot (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `9ea1a113` from `feat/rust-proxy-snapshot`, cut from
`feat/rust-trunk-reconcile` @ `ea882074`; the board claim had named `10cf3d0f` before that commit
and now carries the real base. Scope ends before submission score/token payloads, RPC, daemon,
compose, Dockerfile, config and Python deletion. The crate reads rows only: no projection write,
transaction, socket, sweeper or compose/config touch.

Selection (Tier B), from the manifests and code at this SHA: `cms-db` would place
`ScoreType::of` behind a `cms-db` dependency while `cms-grading` already depends on `cms-db`
(`backend/cms-grading/Cargo.toml:7`), a cycle; `cms-grading` would mix grading with proxy
membership reads and the username policy, and would make a crate without `sqlx` own contest
participation queries. `cms-proxy` is the one survivor: it depends on `cms-db`, `cms-grading`,
`serde_json`, `sqlx` and `thiserror` from the workspace, with `tokio` as a dev-dependency for
`#[tokio::test]`; it owns the proxy reads and the later daemon work. No new external dependency,
so no compare table and no operator question.

Parity rule: `read_contest_snapshot` reads one contest, its memberships, its visible people
and its tasks. A task with no active dataset or a score type that refuses its parameters is
reported in `task_problems` and left out of the task map, as in `ProxyService.py:534-550`.
Display aliases are resolved in bulk with `load_config_inputs`, `resolve_config` and
`get_display_usernames`, and the row key is always the encoded real username. Hidden
participations produce tombstones only; their teams are not announced. The contest key and
every other key use `encode_ranking_id`, and all five maps are `BTreeMap`s. The live oracle is
written from the Python payload lines and cms-grading's ported score types: `Sum` over two
testcases gives 100 with no headers, `GroupMin` over two one-testcase subtasks gives 100 with
`Subtask 0 (30)` and `Subtask 1 (70)`, and UTC Unix seconds come from the fixture's timestamps.

Gate evidence, from `backend/`:

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 3 unit + 6 live + 0 doc-tests passed |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test snapshot_live` twice | rc 0; 6 passed each run against the same server |
| `cargo test -p cms-db --test ranking_projection_identifier --test ranking_projection --test ranking_projection_sql` | rc 0; 4 + 13 + 16 passed |

Precondition proof, all with rc 101 and 4 passed / 2 failed: unset `CMS_DB_TEST_URL`,
empty `CMS_DB_TEST_URL` with a valid `DATABASE_URL`, and `cmsdb_evaluate` in
`CMS_DB_TEST_URL` each fail before connecting with `CMS_DB_TEST_URL must name a scratch
database with "test" in its name; DATABASE_URL is never a fallback`; the last adds
`database "cmsdb_evaluate" is not scratch`. No skip is reported as green.

Negative control: `allowed.get(&row.user_id).copied().unwrap_or(false)` in `display_names`
was changed to `allowed.get(&row.user_id).is_some()`, ignoring the deny verdict. It compiled;
`every_payload_map_and_task_problem_matches_the_oracle` failed rc 101 with the denied user's
`f_name` `"DeniedTwo"` and `l_name` `""` against `"Denied"` and `"Name"`. The file was
restored from a byte copy; `cmp -s` returned 0 and sha256 before and after is
`9825fb916936dcf95ac62fb899933f55b4babf694a4420c0c7614835c69077a4`; the live target passed
again with 6/0.

Parent negative control: the hidden-participation branch was changed to
`if row.hidden && row.user_id == 0`, which compiled and let the hidden user and secret team fall
through into the visible maps. `every_payload_map_and_task_problem_matches_the_oracle` failed rc
101 with `secret_team` and `hidden_user` present on the left and absent on the right. The exact
branch was restored, `git diff --exit-code` on the file returned 0, and the live target passed
6/0 again.

Complexity measured over every touched Rust file: `lib.rs` 6, `snapshot/mod.rs` 200,
`payload.rs` 139, `rows.rs` 50, `tests/snapshot_live.rs` 123 and its `fixture.rs` 127 code
lines; every function at most 40 code lines; longest inline comment block 0; no added lint
suppression. Remaining limitation: the oracle pins Python's recorded payloads rather than
spawning Python at test time, the fixture uses connection-local `TEMP` tables instead of the
full CMS schema, and no daemon or daemon-side shuffling consumes this reader yet.

### S-6e3 — the proxy submission payloads (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `a55f9fc6` from `feat/rust-proxy-submission`, cut from
`feat/rust-trunk-reconcile` @ `57e46037`; the board claim named `34b65573` before that commit
and now carries the real base. Scope stops before RPC validation, sweeper, daemon, projection
writes, compose, Dockerfile, config and Python deletion. No `cms-db`, `cms-grading`, `src/**`,
snapshot or other lane file was touched; no manifest, dependency or new port was added.

Selection (Tier B), from the code at this SHA: three read shapes were considered. Separate
`cms-db` reads for submission, result and token add round-trips and, without an outer
transaction, can observe different committed states. Extending `cms-db::SubmissionResult` with
proxy-only identity, token and validation fields would make the general judging row carry a
consumer's policy. One static joined query in `cms-proxy` follows the statement precedent in
`backend/cms-proxy/src/snapshot/rows.rs:21-26`, needs one round-trip and uses the `sqlx`,
`cms-db`, `serde_json` and `thiserror` edges already in `backend/cms-proxy/Cargo.toml:6-11`.
Three builder placements were considered: `cms-db` would export proxy payload semantics from
the database crate; `cms-grading` would mix token and username identity into grading; a pure
module beside `snapshot/payload.rs` keeps all ranking payload shaping in the crate that will
own the daemon. Only the joined proxy read and the proxy payload module survive, so no compare
table and no operator question.

Parity rule: `score_payloads` and `token_payloads` reproduce
`src/cms/service/ProxyService.py:575-631` exactly. The submission id is decimal
(`:578`), its payload is encoded username, encoded task name and submission time
(`:579-582`); the score subchange key is submission time, submission id, `s`
(`:584-585`) and the payload starts with submission and time (`:586-588`), gaining
the unrounded score and `extra` only for a scored result (`:590-594`). The token
subchange key is token time, submission id, `t` and its payload carries `token: true`
(`:612-623`). `SubmissionResult.scored()` at `src/cms/db/submission.py:565-585` needs
`score`, `score_details`, `public_score`, `public_score_details` and
`ranking_score_details` all non-null; the joined read projects the two JSON documents
as presence flags and decides the flag in one place. `scored_at` appears nowhere in
this payload or read. The result join uses the task's `active_dataset_id`, matching
`get_result()` at `src/cms/db/submission.py:139-158`. `contest_id`, `hidden` and
`official` travel in the read model without contest or visibility enforcement; the
later RPC host owns that policy. Both maps are `BTreeMap`s and every name uses
`cms_db::encode_ranking_id`.

Gate evidence, from `backend/` (`<scratch>` is a database whose name contains `test`):

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 7 unit + 6 snapshot live + 13 submission live + 0 doc-tests passed |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test submission_projection_live` twice | rc 0; 13 passed each run against the same server |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test snapshot_live` | rc 0; 6 passed |
| `cargo test -p cms-db --test ranking_projection_identifier --test ranking_projection --test ranking_projection_sql` | rc 0; 4 + 13 + 16 passed |

Precondition proof, each with rc 101 and 0 passed / 1 failed on
`a_missing_submission_is_none`: unset `CMS_DB_TEST_URL` with a valid `DATABASE_URL`,
empty `CMS_DB_TEST_URL` with a valid `DATABASE_URL`, `cmsdb_evaluate` and a malformed
URL. All panic at the fixture's guard before connecting with
`CMS_DB_TEST_URL must name a scratch database with "test" in its name; DATABASE_URL
is never a fallback`; the last two add `database "cmsdb_evaluate" is not scratch` and
`invalid URL (error with configuration: relative URL without a base)`. The five
fixture unit tests also pass inside the live target and cover the named refusals
without connecting.

Negative control: the score subchange suffix in `format!("{}{}s", ...)` was changed to
`t`. It compiled; `a_fully_scored_submission_matches_the_python_oracle` failed rc 101
with left key `179585730010t` against right key `179585730010s` (0 passed, 1 failed,
12 filtered out). The file was restored from a byte copy: `cmp -s` rc 0 and sha256
`b15d2e8c21c43c667bd9991be648a2ee5d8f5a5d375f7e256f266b5423d1eb91` before and after;
the live target passed 13/0 again.

Parent negative control: the payload guard was changed from `if projection.scored` to
`if projection.score.is_some()`. It compiled and `a_partial_result_omits_score_and_extra`
failed rc 101 with `score: 9.5` and `extra` on the left and neither field on the right. The
exact guard was restored, `git diff --exit-code` on the file returned 0, and the owning test
passed 1/0 again.

Complexity measured over every touched Rust file: `lib.rs` 13, `submission/mod.rs` 63,
`submission/payload.rs` 168, `submission/rows.rs` 34,
`tests/submission_projection_live.rs` 183 and its `fixture.rs` 121 code lines; every
function at most 25 code lines; longest inline comment block 0; no added lint
suppression; all removed crate-doc lines reappear verbatim. Remaining limitation: the
oracle pins Python's recorded payloads rather than spawning Python, the fixture uses
connection-local `TEMP` tables instead of the full CMS schema, and no RPC host or
daemon consumes this reader yet.

### S-6e4 — the proxy service core and RPC table (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `4aeeb5c7` from `feat/rust-proxy-service`, cut
from `feat/rust-trunk-reconcile` @ `ab611c81`; the board claim named `f2a48fa8` from before
the claim commit and now carries the real base. The lane commits are `ba3116f9` (service
core) and `9f74ac37` (production URL fix, live task-read proof and shared test guard).
Scope stops before a bound socket, deployment environment, sweeper, compose, Dockerfile,
config and Python deletion.

Selection (Tier B), from the code at this SHA: three ways to bridge synchronous
`cms-svc` handlers (`backend/cms-svc/src/service.rs:44-57`, `Method.handler` is a `fn`
pointer) to async `sqlx` were considered. An async service behind a worker mailbox
would add a second queue and reply correlation that `cms-svc::Host` has no use for;
a new Tokio runtime per call would repeat runtime setup and pool work for every
notification; one `ProxyBackend` over one shared multi-thread runtime and one lazy
pool matches the synchronous precedent in `backend/cms-worker/src/api.rs:94-107` and
keeps one serialized service state. Only the last survives, so no compare table and
no operator question. The contest is not frozen in the constructor:
`cms_db::contest_binding` (`backend/cms-db/src/binding/resolve.rs:37-56`) resolves it
once per serialized pass, so a registry rebind is seen by the next call and the
previous task key stays a prune scope just as it does on a rename. Dataset updates
batch all eligible submissions into one writer transaction instead of Python's
per-submission enqueue: the final projection rows are the same, there are fewer
round-trips, and the refresh is all-or-nothing.

State and API: the mutex owns `pushed_tasks` as the full encoded key and task map,
plus `scores_sent_to_rankings` and `tokens_sent_to_rankings` as `BTreeSet<i32>`;
ids enter a set only after their write succeeds. Duplicate direct notifications
write again, as Python does. `search_operations_not_done` is inherited from
`TriggeredService` in Python but deliberately absent here: it belongs to S6e5 with
the sweeper, and no fake no-op method was added.

Gate evidence, from `backend/` (`<scratch>` is the same database whose name contains
`test`, used twice for the submission target):

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 12 unit + 22 fake-backend + 6 guard + 7 service-read live + 2 snapshot live + 8 submission live + 0 doc-tests passed |
| `cargo test -p cms-proxy --test proxy_service` | rc 0; 22 passed |
| `cargo test -p cms-proxy --test scratch_guard` | rc 0; 6 passed, once rather than once per live target |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test service_reads_live` twice | rc 0; 7 passed each run against the same server |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test snapshot_live` twice | rc 0; 2 behavioral passed each run |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test submission_projection_live` twice | rc 0; 8 behavioral passed each run against the same server |
| `cargo test -p cms-svc --lib` | rc 0; 56 passed |
| `cargo test -p cms-db --test ranking_projection_identifier --test ranking_projection --test ranking_projection_sql` | rc 0; 4 + 13 + 16 passed |

Precondition proof: production code now accepts any valid PostgreSQL URL; two
constructor unit tests cover a `cmsdb_evaluate` lazy pool and a malformed URL
that refuses without echoing `secret` (`service/database/backend.rs`). The
scratch-name guard lives only in `tests/support/scratch.rs`, is used by all
three live fixtures and is proved once by the six `scratch_guard` tests;
`DATABASE_URL` is never a fallback.

Parity order: direct score and token notifications read the submission before
resolving the binding, matching `ProxyService.py:656-662`, so
`a_missing_submission_outranks_a_binding_failure` proves `Submission not found.`
wins over an injected binding failure and no binding read occurs.

Negative control: the hidden scope in `backend/cms-proxy/src/service/core.rs` was
changed from `Scope::Id(contest_id)` to `Scope::Text(snapshot.contest_key.clone())`.
It compiled; `cargo test -p cms-proxy --test proxy_service` returned rc 101 with
19 passed / 2 failed, and
`batches::reinitialize_writes_five_batches_in_python_order` showed left
`[(Tasks, [Text("sum_contest")]), (Hidden, [Text("sum_contest")])]` against right
`[(Tasks, [Text("sum_contest")]), (Hidden, [Id(7002)])]`. The file was restored from
a byte copy: `cmp -s` rc 0 and sha256
`78b8f12c9cd032b7353d9a3ea626f1cb71418db00e4d46f12eca5fd616087809` before and after;
the target passed 21/0 again.

Follow-up negative control: the task-membership SQL in
`backend/cms-proxy/src/service/database/tasks.rs` was changed from `EXISTS` to
`NOT EXISTS`. It compiled; `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy
--test service_reads_live` returned rc 101 with 3 passed / 4 failed, and
`task_in_contest_with_active_dataset_is_projected` showed left
`Some(TaskContestProjection { in_contest: false, active_dataset_id: Some(801) })`
against right `in_contest: true`. The file was restored byte-identically:
`cmp -s` rc 0 and sha256
`a6fcee8f629bb76c656b4ae97345700f435bdc53c4963c4018a73a2cf636f3a9` before and
after; the live target passed 7/0 again.

Parent negative control: the shared visibility predicate was changed from
`projection.contest_id == contest_id && !projection.hidden && projection.official` to
the same expression without `projection.official`. It compiled and
`notifications::score_ignores_wrong_contest_hidden_and_unofficial_rows` failed rc 101
with left `1` write against right `0`. The exact predicate was restored,
`git diff --exit-code` on the file returned 0, and the owning test passed 1/0 again.

Complexity measured over every touched Rust file after the follow-up: largest
code-line counts 187 (`tests/proxy_service/notifications.rs`), 186 (`service/core.rs`
and `tests/proxy_service/fixtures.rs`) and 156 (`service/database/backend.rs`);
every function at most 40 code lines (longest 27), longest inline comment block
1, no added lint suppression. Documentation removed in the follow-up was either
the scratch-only constructor policy or the frozen contest-id sentence, both
replaced by the corrected text at the same location. Remaining limitations: the
test infrastructure shares one guard implementation across three fixtures but
each fixture keeps its own `TEMP` seeding; the fake backend proves orchestration
and final batch parity rather than SQL execution; no host, socket or sweeper
consumes the method table yet.

Follow-up `9f74ac37` on `ba3116f9`: the production backend no longer knows the
scratch-name rule, the two service task reads have live targets, the three live
fixtures share one guard implementation, and direct notifications keep Python's
read order. Both lane commits are merged at `4aeeb5c7`; the parent mutation above
is the final independent control.

### S-6e5 — the proxy sweeper, inherited trigger and host (2026-11-28)

Merged into `feat/rust-trunk-reconcile` at `60a6b8d3` from `feat/rust-proxy-daemon`, cut from
`feat/rust-trunk-reconcile` @ `045077ee`: the board claim's `c946d635` predates the claim
commit and is corrected here. The lane commits are `d7c65bfd` (sweeper and host) and
`100b55db` (readiness and unconditional cleanup). Scope stops before compose, Dockerfile,
deployment config, production swap and Python deletion.

Selection (Tier B), from the code at this SHA — three candidates were generated
for each question and no straw man was kept:

1. *What the 347-second pass reads.* Reading the full contest snapshot on every
   pass repeats the participation, username-policy, alias, dataset and score-type
   reads (`snapshot/mod.rs:74-97` before this slice). Building a separate raw
   `contest_tasks` projection inside the service would duplicate the SQL and the
   score-type interpretation that `read_tasks`/`build_task` already own. A
   task-only `read_task_snapshot` that shares `read_contest_basis` with the full
   reader, with the people read only on reinitialize, is the single survivor:
   identical task payloads and `task_problems`, fewer reads per pass.
2. *Who runs the loop.* A Tokio task cannot call `DatabaseBackend`'s
   `Runtime::block_on` from inside that same runtime (`service/database/backend.rs`).
   Driving the sweeper from an RPC handler leaves no thread to run it between
   calls, and `cms-svc::Host` already uses `std` threads for connections. One
   dedicated `std::thread` with a `Condvar` is the single survivor.
3. *How recovery writes.* One write per missing row repeats the transaction N
   times and can advance sent ids partially; reusing `dataset_updated` per row
   re-announces the task set N times and reads by task, not by contest. One
   combined `Submissions`/`Subchanges` transaction after all payloads are shaped
   is the single survivor: same final rows, one round-trip, and both sent sets
   advance together or not at all.

No candidate ties on the ranking axes, so no operator question was opened. The
trait's two new reads have defaults: a task snapshot projects the full snapshot,
while a backend that cannot read contest-wide submissions refuses with a named
error rather than reporting an empty sweep — the same rule
`TriggeredService._missing_operations` applies when a subclass does not implement
it. `ProxyService` is `Clone` over `Arc` backend, state and wake signal so a
handler and the sweeper observe one service. The one file outside the dispatch
scope, `tests/proxy_service/methods.rs`, had to change: its S6e4 assertion
`!names.contains("search_operations_not_done")` contradicted this slice's required
seven-method table. The edit adds the name to the literal and flips that one
assertion; no other prior assertion was touched.

Gate evidence from `backend/` (`<scratch>` is the same `CMS_DB_TEST_URL` database
whose name contains `test`):

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 16 unit + 5 binary-settings + 1 daemon + 22 service + 18 sweeper + 6 guard + 7 service-read live + 4 snapshot live + 10 submission live + 0 doc-tests passed |
| `cargo test -p cms-proxy --test proxy_sweeper` | rc 0; 18 passed |
| `cargo test -p cms-proxy --test proxy_daemon` | rc 0; 1 passed |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test snapshot_live` twice | rc 0; 4 passed each run |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test submission_projection_live` twice | rc 0; 10 passed each run |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test service_reads_live` | rc 0; 7 passed |
| `cargo test -p cms-svc --lib` | rc 0; 56 passed |
| `cargo test -p cms-db --test ranking_projection_identifier --test ranking_projection --test ranking_projection_sql` | rc 0; 4 + 13 + 16 passed |
| `cargo build -p cms-proxy --bin cms-proxy` | rc 0 |

Negative control: `recover` in `src/service/sweep.rs` was changed from
`if !is_visible_official(row, contest_id)` to `if row.contest_id != contest_id ||
row.hidden`, dropping only the official check. It compiled;
`cargo test -p cms-proxy --test proxy_sweeper` returned rc 101 with 17 passed and
`recovery::excluded_rows_and_already_sent_ids_are_not_recovered` showing left
`SweepReport { reinitialized: false, scores: 1, tokens: 1 }` against right
`SweepReport { reinitialized: false, scores: 0, tokens: 0 }`. The file was restored
from a byte copy: `cmp -s` rc 0 and sha256
`3c6fe82266bdcc33c0c8734b91fecd1e041733d33e09159d58ad5de0ccda214f` before and
after; the target passed 18/0 again.

Complexity measured over all 27 touched Rust files: largest file 234 code lines
(`tests/proxy_sweeper/fake.rs`), longest function 35, longest inline comment
block 1, no added lint suppression or placeholder, and all crate-doc lines from
the split reappear verbatim. Remaining limitations: the fake backend proves
orchestration, not PostgreSQL execution; the live fixtures use connection-local
`TEMP` tables; the daemon test uses one process-global stop slot and is therefore
a single serialized test; registration enablement with empty `[proxy_service].rankings`
is deferred to the compose cutover slice.

Follow-up after `d7c65bfd` (same lane, separate logical commit): two lifecycle
defects were closed. Readiness had been printed by the binary before
`ProxyDaemon::run` announced anything, so a supervisor could see a listening
address before the ranking had its tasks; `run` now takes a `ready: FnOnce()`
callback fired after reinitialize, stop attachment and sweeper start, directly
before `Host::run`. The binary supplies the print closure. The host error path
also used `?` on `host.run()`, leaving the sweeper thread waiting 347 seconds
after `run` returned; `finish` now wakes and joins on every path, keeps a host
error as the deciding error, and reports a wake or join failure beside it in
`DaemonError::HostAndCleanup`. `SweepWait::try_request` is the one wake
implementation behind both the infallible RPC trigger and the fallible cleanup.

The readiness barrier is the daemon test's synchronization point: the callback
sends on a channel, and the test asserts exactly five snapshot batches in
Contests, Teams, Users, Hidden, Tasks order before it dials. Three unit tests
cover cleanup with an injected host error (wake consumed, sweeper flag set),
a panicking sweeper after a clean host, and both failures together.

Follow-up gate evidence from `backend/` (`<scratch>` is the same
`CMS_DB_TEST_URL` database):

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 19 unit + 5 settings + 1 daemon + 22 service + 18 sweeper + 6 guard + 7 service-read live + 4 snapshot live + 10 submission live + 0 doc-tests |
| `cargo test -p cms-proxy --test proxy_daemon` | rc 0; 1 passed |
| `cargo test -p cms-proxy --test proxy_sweeper` | rc 0; 18 passed |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test snapshot_live` twice | rc 0; 4 passed each |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test submission_projection_live` twice | rc 0; 10 passed each |
| `cargo test -p cms-svc --lib` | rc 0; 56 passed |
| `cargo test -p cms-db --test ranking_projection_identifier --test ranking_projection --test ranking_projection_sql` | rc 0; 4 + 13 + 16 passed |
| `cargo build -p cms-proxy --bin cms-proxy` | rc 0 |

Follow-up negative control: `ready()` in `src/daemon/host.rs` was moved above
`self.service.reinitialize()`. It compiled;
`cargo test -p cms-proxy --test proxy_daemon` returned rc 101 with 0 passed and
`a_host_initializes_answers_recovers_and_stops_with_its_sweeper` showing left
`0` against right `5` for `five batches exist at readiness`. The file was
restored from a byte copy: `cmp -s` rc 0 and sha256
`29d90f0922d2db021e394b74a969da6d1e5c79dfe8d716dc122f7ce75752a572` before and
after; the target passed 1/0 again. Complexity over the five changed Rust files:
largest 195 code lines (`src/bin/cms-proxy.rs`), longest function 26, longest
inline comment block 1, no added suppression or placeholder.

Parent negative control: `search_operations_not_done` was changed to return
`Value::Null` without calling `service.request_sweep()`. It compiled and
`methods::search_operations_not_done_sets_the_wake_flag_and_answers_null` failed
rc 101 with 0 passed / 1 failed / 17 filtered. The exact handler was restored,
`git diff --exit-code` on the file returned 0, and the owning test passed 1/0.

Two commit SHAs belong to this row: `d7c65bfd` closed the original S6e5 slice
and `100b55db` closed the lifecycle defects. Both are merged at `60a6b8d3`; the
parent trigger mutation above is the final independent control.

### S-6e6: the repository proxy cutover (2026-11-28)

Lane `feat/rust-proxy-cutover`, cut from `feat/rust-trunk-reconcile` @ `94baf4e3`
and merged at `2e1b0f9f`. The lane commits are `2124b3e8` (image, compose and
projection oracle) and `b6a5c648` (direct command, no `CMS_CONFIG`, configured
publish port and canary runbook). The board row originally named the pre-claim
landing HEAD `91091119`; the actual board claim and lane base are `94baf4e3`.
Scope stops before deployment, restart, live-contest swap and Python deletion.

Selection (Tier B), from the code at this SHA. Three candidates were generated
per question, no straw man was kept, and every question has one survivor:

1. *How the container enters the proxy.* (A) Replace the compose entrypoint with
   `cms-proxy` directly. (B) Keep the Python image and wrap its entrypoint in a
   shell script that eventually calls the Rust binary. (C) Add a Rust sidecar and
   keep the Python listener on 28600. B keeps a Python runtime in the service's
   path and one more shell to fail; C leaves two writers of the same projection
   tables and two answers to "who owns the front door". Only A gives no Python
   runtime, one writer and one listener. No ranking axes tie, so no question.
2. *The parity oracle.* (A) Call the current Python `ProxyService` methods and
   `write_projection` against a scratch database. (B) Pin an expected JSON file
   copied from one good run. (C) Reimplement the payload mapping inside the
   harness. B freezes one run's bytes and cannot notice a change to the source
   methods; C tests a copy that drifts from the source. A is the only candidate
   that exercises the shipped methods on the frozen schema. No question.
3. *The healthcheck.* (A) `pgrep -x cms-proxy`. (B) An RPC-client probe that
   needs a secret in the healthcheck and a client in the runtime image. (C) A
   shell TCP probe with `python3` and `socket`. B adds a second consumer of the
   RPC secret and a new client dependency; C uses a shell runtime helper and
   cannot tell the Rust process from the old Python listener. A matches the
   existing Rust service checks (`pgrep -x cms-scoring`) and needs neither. The
   operator runbook still requires one front-door score or token request before
   stopping Python, because a live process check is not a behaviour check.

`parity.py config` no longer empties `[proxy_service].rankings`: `ProxyExecutor`
writes local projection tables and performs no HTTP ranking retry, so the stale
rewrite only hid a configured data target. The render-parity README records the
corrected behaviour and points at the projection oracle.

The projection oracle runs inside the built core image. It creates a uniquely
named database containing `test` from `dev/fixtures/cms_schema.sql`, applies the
panel's ranking-table migration, seeds contest 7002 through the CMS models, and
drives the real `initialize`, `operations_for_score` and `operations_for_token`
paths with a captured enqueue. One `write_projection` call commits all seven
batches. It clears only the seven tables, starts the real `cms-proxy` binary on
port 0, waits for the post-initialization readiness line, triggers
`search_operations_not_done`, stops through `quit`, and compares the canonical
business rows with `updated_at` excluded. The gate bind-mounts the frozen
schema because `.dockerignore` keeps `dev/` out of the image. `CMS_PROXY_BIN`
mounts a locally built binary without rebuilding the image. The URL guard reads
only `CMS_DB_TEST_URL`, refuses a database name without `test`, and drops its own
database and process on every exit path.

Safe production runbook (documentation only, not executed by this slice):
build and tag the new image; confirm in CMS and in the monitor, not in the
service registry, that no contest is live; start a temporary
`cms-proxy-canary` from the new image on container and host port 28601 with the
same `DATABASE_URL`, `RPC_SECRET` and shard, while Python still owns 28600;
point `cms-scoring-service`'s `PROXY_SERVICE_ADDR` at `cms-proxy-canary:28601`
and recreate only scoring inside the no-contest window; send one real
submission, score or token request through the existing front and verify the
row in `ranking_submissions` and `ranking_subchanges`; only then recreate
`proxy-service` with the direct Rust command and restore scoring's normal
`cms-proxy-service:28600` address; stop the canary and observe one full sweep.
A failed front-door proof restores scoring's Python address, leaves Python on
28600 and removes the canary. No deploy, restart, contest change or Python
deletion belongs to this repository cutover.

Evidence from the lane (the scratch URL value is never written here):

| Command | Result |
|---|---|
| `cargo fmt --all -- --check` | rc 0 |
| `cargo clippy -p cms-proxy --all-targets -- -D warnings` | rc 0 |
| `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy` | rc 0; 19 unit + 5 settings + 1 daemon + 22 service + 18 sweeper + 6 guard + 7 service-read live + 4 snapshot live + 10 submission live + 0 doc |
| `docker build --build-arg APT_MIRROR=mirrors.tuna.tsinghua.edu.cn -t cms-parity:local .` | rc 0; the default archive mirror was aborted after repeated IPv6 fetch retries, the build arg only changes the fetch source |
| `CMS_DB_TEST_URL=<scratch> CMS_IMAGE=cms-parity:local tests/test_proxy_cutover.sh`, twice | rc 0 both; 22 passed, 0 failed each |
| follow-up `tests/test_proxy_cutover.sh` with the same URL and image | rc 0; 25 passed, 0 failed, one harness run with the same hash |
| `docker compose --profile core --profile contest --profile proxy config` | rc 0; renders `PROXY_SERVICE_PORT: "28600"` and `PROXY_SERVICE_ADDR: cms-proxy-service:28600` |
| `tests/test_config_sync.sh` | rc 0; 53 passed, 0 failed |
| `tests/test_expose_wiring.sh` | rc 0; 30 passed, 0 failed |
| `scripts/__check_agent_protocol.sh` | rc 0; AGENTS.md match, 62 lines |
| `tests/test_var_coverage.sh`, `tests/test_config_dedup.sh`, `tests/test_config_cross_section.sh`, `tests/test_service_wiring_render.sh` | rc 0; 25, 9, 4 and 74 passed |
| `tests/test_proxy_cutover.sh` with no `CMS_DB_TEST_URL` | rc 1, names `CMS_DB_TEST_URL` and does not report success |
| `scripts/parity/proxy_projection.py`, two consecutive runs | rc 0 both; 7 tables, 13 operations, document hash `2ccf99f5490758e2e213ee41c3bc8cc39521ced1e6460cdffc7064184f597dfb`; zero leftover scratch databases |

Per-table business rows (Python equals Rust in both runs):
`ranking_contests` 1 / `940aae61f171aae079d005b5ee5ab3a338a3812e0f81333d848009a8766c6636`,
`ranking_tasks` 1 / `441417d85f5c2862ec4f73c7e3b679f6f6bda59a3bf570be406ca43a4392477b`,
`ranking_teams` 1 / `777aacffba0002d4b1638266c9a42fba3b41e82182550ede31d98dbb92c45d29`,
`ranking_users` 3 / `ef8b32f785cd070f055a970cdd4392a8a98bee0e08f639c5ce33786bf80d8584`,
`ranking_submissions` 3 / `2523ac9081e2bba425b1d63c8ae5802ef705113e805ea648b9fa9457a4d53120`,
`ranking_subchanges` 4 / `c16fa4006bdf2ba96d2c874284b510e68014a3eff2230748c706b97a4d3d1f0e`,
`ranking_hidden` 1 / `2b01b2190e00dd0aa5f4ae8050d417dc566d58f1c3d5bfe67185356f17c729bb`.

Negative control: the score subchange suffix in
`backend/cms-proxy/src/submission/payload.rs` was changed from `s` to `S`. It
compiled, and the harness exited 1 with `ranking_subchanges` showing Python
keys `157786920010s` and `157786920070s` against Rust keys `157786920010S` and
`157786920070S` while the token keys stayed equal. The source was restored from
a byte copy: `cmp` equivalent and sha256
`b15d2e8c21c43c667bd9991be648a2ee5d8f5a5d375f7e256f266b5423d1eb91` before and
after, `git diff --exit-code` rc 0 on the file, then a forced debug rebuild and
a green harness run with the same document hash. The final diff contains no
backend Rust mutation.

Complexity over the new files: 235, 126 and 81 code lines; longest function 34;
no new lint suppression, placeholder or dependency. Remaining limitation: the
production swap is deliberately unexecuted, and a live process check is not a
behaviour check, so the runbook's front-door request stays mandatory.

Parent verification after merge `2e1b0f9f`: the cutover gate passed 25/0 with
the same seven-table hash; `cargo test -p cms-proxy` passed 92/0 and the binary
build passed; compose rendered direct `cms-proxy`, no `CMS_CONFIG`, host 28600
to target 28600 by default and host 28600 to target 28601 when overridden;
config sync 53/0, expose 30/0, service wiring 74/0 and agent protocol rc 0.
The initial parent compose inspection used too short a grep window and the
script invocation lacked `bash`; both were parent command errors, and the
corrected JSON/`bash` reruns passed.

Process deviations recorded without rewriting history: the lane amended its
own unpushed `890cb5ac` to `2124b3e8` before handback, so the final branch has
`2124b3e8` and `b6a5c648`; no shared branch was rewritten. One attempted patch
to nonexistent `scripts/parity/projection.py` failed and changed nothing; the
landed oracle is `scripts/parity/proxy_projection.py`. The parent merge body
has one 73-character line because its length assertion did not stop the shell
sequence; the merge was left intact rather than rewritten.

### S-6f1 — retire the Python log service (2026-11-28)

The Rust `cms-log-service` was already the deployed logger (`docker-compose.yml:177`), while the
Python module survived as an installed-but-unused second implementation. The only Python importer
was its own unit test (`src/cmstestsuite/unit_tests/service/LogServiceTest.py:26`); no compose
command, script or runtime module named `cms.service.LogService`.

| Candidate | Hard requirement | Result |
|---|---|---|
| Delete `LogService.py`, `scripts/cmsLogService` and the unit test; keep Rust only | single source; no Python path; no new service/port | **survivor** |
| Keep the Python module as a manual fallback | single source | rejected: two implementations of one logger |
| Keep the Python module only as an uninstalled test oracle | no Python path in the slice | rejected: still a Python path, and Rust tests already own the contract |

Rust replacement evidence: `backend/cms-svc/src/log`, `tests/log/service.rs`,
`tests/log/formatter.rs` and `tests/log_service/startup.rs`. The Rust service starts in **3 ms**
(3/4/3 ms) from the release binary to its "listening on" line; the Python comparator is unavailable
because the Python package is not installed in this checkout (P-07).

Delete set: `src/cms/service/LogService.py` (122), `src/scripts/cmsLogService` (48),
`src/cmstestsuite/unit_tests/service/LogServiceTest.py` (80), and the `scripts/cmsLogService`
entry in `src/setup.py`. Python rows fall 397 → 395; lines 73,325 → 73,122. Register updated;
the coverage gate must stay green at 395/202.
---

## S-9e0 — the shared login-security crate (2026-11-28)

Lane `.worktrees/rust-login-security`, branch `feat/rust-login-security`, base
`feat/rust-trunk-reconcile` @ `0f5fd4dd`. Status: done — local merge
`a962f52c` (lane `358951ca`, landing pre-merge `bbfa6ecd`), not pushed.
The crate owns the
account/IP counters, the attempt-ledger contract and every refusal body for
both web surfaces; it does not own the database ledger, CAPTCHA provider, a web
server, compose, a deploy or any Python deletion.

### Selection (one survivor each, no operator question)

- Placement: a dedicated `cms-security` crate beats adding the policy to
  `cms-svc` or `cms-db`. The first keeps one source of truth for both surfaces;
  the other two make the RPC and database crates own Redis and provider policy
  that neither needs to persist or transport. Rejected without a table because
  only one candidate satisfies the one-source invariant.
- Client: stable `redis` 0.32.7 survives over `fred` 10.1.0 and a custom RESP2
  client on final end-user behavior. The pinned release is stable, BSD-3-Clause,
  Rust 1.80+, has `ConnectionManager` reconnection and native transactions;
  `fred`'s broader deployment API changes no refusal a client can observe, and
  a hand-written protocol client moves RESP parsing into CMS. `redis` 2.0.0-rc.4
  is excluded as a pre-release. The operator explicitly rejected ranking on
  developer effort, diff size, dependency count or migration size.
- Ledger handoff: a returned `FailureReport` survives over a callback sink and
  a channel. It makes the once-only threshold crossing explicit, keeps the
  database out of the crate and lets the future async web caller persist the
  report once, after the counter lock is released.
- Redis mutation: a `MULTI`/`EXEC` pipeline survives over a non-atomic pipeline
  and Lua. The final rows match Python while `INCR`/`EXPIRE` and
  `RPUSH`/`EXPIRE`/`LTRIM` commit atomically; Lua would add script support with
  no end-user change. `SCAN` with sorted stripped keys survives over `KEYS`
  because a large shared instance is not blocked by a namespace read.

### Direct and transitive crates added

`cargo info redis@0.32.7 --offline`: version 0.32.7, BSD-3-Clause, rust 1.80.

| Crate | Version | License |
|---|---|---|
| redis (direct, `default-features=false`, `tokio-comp` + `connection-manager`) | 0.32.7 | BSD-3-Clause |
| arc-swap | 1.9.5 | MIT OR Apache-2.0 |
| combine | 4.6.9 | MIT |
| num-bigint | 0.4.8 | MIT OR Apache-2.0 |
| num-integer | 0.1.47 | MIT OR Apache-2.0 |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 |
| tokio-util | 0.7.20 | MIT |

Tokio gained the `sync` and `time` features in the workspace manifest; no
other dependency was added.

### Evidence

`cargo fmt --all -- --check` rc 0; `cargo clippy -p cms-security --all-targets
-- -D warnings` rc 0; `CMS_REDIS_TEST_URL=<disposable DB 15> cargo test -p
cms-security` rc 0 with 5 unit, 7 counter, 7 local-store, 8 policy-oracle and
6 live-Redis tests, 33 passed / 0 failed. The live target passed 6/0 twice.
`cargo check --workspace --all-targets` rc 0; `cargo test -p cms-db --lib` 23/0;
`cargo test -p cms-proxy` 92/0; config sync 53/0; expose wiring 30/0; agent
protocol rc 0. New Rust files measure 193 code lines at most and the longest
function is 36 lines; no inline comment exceeds one line, and there are no new
lint suppressions or placeholders.

`CMS_IMAGE=cms-parity:local bash tests/test_login_security_parity.sh` passed
twice, each with two replays: 116 steps, 1098 compared leaves, Python and Rust
canonical document sha256 both
`1c15b3fc8c705c7b232ded069b7198f8b925a2b84e707cc0cf4c635ee1eb6d62`. Exactly
three fields are normalised: attempt `at` becomes `<epoch-ms>`, TTL and retry
become absent/zero/positive-within-window; every count, key, list entry,
decision, status and message compares byte for byte.

Negative control: the non-loopback IP increment in `counters.rs` was changed to
`if false && !is_loopback(ip)`, rebuilt, and the parity harness exited 1 with
`MISMATCH at $.steps[6].result.keys.length: python=2 rust=1`. The file was
restored byte-identically: sha256
`ebfac3e2101ac9b0c987b6726e1aabc0a9292c2e24bec60f6334835f08ab4c01` before and
after. The binary was rebuilt and two green harness runs reproduced the same
document hash. No mutation remains in the final diff.

### Limitations

The DB lockout ledger and exemptions, CAPTCHA provider and decision, both web
servers, compose, production and Python deletion remain outside this slice.
The parity tool uses wall-clock timestamps, so attempt `at` and Redis TTL are
normalised rather than compared as exact numbers.

### Follow-up after `ddc88e3e` (2026-11-28)

The first commit's hand-written IP parser and its transcribed oracle were
wrong. It accepted malformed `:::1`, rejected valid zero-padded groups, and
pinned `::ffff:127.0.0.1` as non-loopback. That pin came from a direct run in
`cms-parity:local`, which is Python 3.12.3 and reports mapped addresses as
false. A host Python 3.14.10 corpus was supplied in that review, but the
parent later established that it was supplied by mistake. It is not an
operator decision and it is not the runtime being replaced. The parent ran the
same corpus inside `cms-parity:local` (Python 3.12.3) and those values are
authoritative. The earlier mapped-true corpus is kept here only as history: it
claimed `::ffff:127.0.0.1` and `::ffff:7f00:1` were loopback; the production
runtime reports false for both. The malformed, scoped and zero-padded cases
agreed across versions.

That intermediate parser used `std::net::IpAddr`/`Ipv6Addr`, stripped one
nonempty scope, and mapped IPv4-mapped addresses to IPv4. Its 37-value Python
3.14.10 corpus and mapped-case shim are superseded by the final adjudication
below; they are kept only as the record of the correction.

TTL zero is now deterministic: the `(raw, ttl)` to bucket conversion is a pure
helper in `storage/redis.rs`, unit-tested for ttl 0 as live zero, ttl -1 and -2
as absent, and a malformed count as `SecurityError::MalformedValue`. The
100 ms `PSETEX` race and its scenario step were removed; no-expiry and normal
positive-TTL live tests remain. Error boundaries gained `SecurityError::Clock`
and `InvalidSpan`, finite-span checks in local and Redis paths, finite injected
clock checks, a named clock error instead of `SystemTime::expect`, and Redis
error-kind mapping (I/O and connection to `Unreachable`, protocol or type to
`Command`). The false claim that Redis `write` follows a Python `SETEX` path
was corrected: Python uses SET plus EXPIRE. `build_backend` lost its unused
window argument and all callers were updated. `disposable_redis_config` takes
one URL argument, accepts bracketed IPv6, refuses unbracketed IPv6 and keeps
refusing credentials, query, fragment and DB 0; the replay binary derives the
nonzero DB from the URL while the shell still selects DB 15.

The Python harness was split into `login_security.py` (CLI, URL, config,
orchestration, report), `login_security_replay.py` (one handler per operation)
and `login_security_diff.py` (canonicalisation, first difference, leaf count).
The shell comment block is one WHY line and cleanup reports a real removal
error instead of swallowing it.

Follow-up evidence at `a71ee6e0` (superseded by the final section below):
`cargo fmt --all -- --check` rc 0; `cargo clippy -p cms-security --all-targets
-- -D warnings` rc 0; crate tests 39 passed / 0 failed (8 unit, 7 counters,
9 local store, 8 policy oracle, 7 live Redis); live target 7/0 twice;
workspace check rc 0; cms-db 23/0; cms-proxy 92/0; config sync 53/0;
expose 30/0; protocol rc 0; shell syntax rc 0. Two parity harness invocations
passed, each with two replays: 115 steps, 1131 compared leaves, both Python
and Rust canonical documents sha256
`126a83f5be7664f96357841a7d21a00f072b0ba492f4813cdfb53a0ee5629503`.
Quality over that diff was 228 code lines and 36-line longest function; those
maxima were re-measured and replaced by the final counts below.

The first mapped-loopback control in `a71ee6e0` tested the now-removed shim;
it proved that the shim could be falsified and is superseded, not the final
parity control. The final control after that commit makes the mapped case
return true and is reported below. A second control made Redis I/O errors map
to `Command`;
`an_io_failure_maps_to_unreachable_not_a_command_failure` failed rc 101 and
restored byte-identically at sha256
`933592fe04677f13f0f93921c25e85676a7e73e8620925f67ae70606609c43ee`. The
prior IP-increment control remains in the history of `ddc88e3e`.

Limitations unchanged: no DB ledger or exemptions, CAPTCHA provider or
decision, web server, compose, production action or Python-source deletion.
The 3.12-versus-3.14 mapped-address disagreement is adjudicated in the final
section below; no shim or version override remains in the oracle.

### Final oracle adjudication after `a71ee6e0` (2026-11-28)

The parent ran the disputed corpus inside `cms-parity:local`. The production
image is Python 3.12.3 and its real `cms.server.login_counters.is_loopback`
is the oracle for this migration because it is the runtime being replaced. The
host Python 3.14.10 differs only on IPv4-mapped loopback: 3.12 reports
`::ffff:127.0.0.1` and `::ffff:7f00:1` as false, 3.14 reports them true. The
adjudication is production image wins; the earlier 3.14 corpus was supplied by
the parent by mistake, is not an operator decision, and is superseded.

`loopback_for` and its `ipaddress` import were removed from
`login_security_replay.py`. The scenario `loopback` operation now calls the
real CMS method directly for every address, with no monkeypatch, shim or
version override. The corpus was regenerated inside the image from that
method: 43 values including the parent's `:::1` invalid, `::01`/`::001`/
`::0001` loopback, `fe80::1%lo` non-loopback and mapped addresses false. It is
pinned in `policy.rs` (identifiers renamed to `PRODUCTION_CORPUS` and
`every_production_corpus_value_is_classified_identically`) and in the single
scenario source. The source citation moved from an inline implementation
comment into the test module's doc comment; version evidence stays here.

Rust `ipv6_loopback` is now `Ipv6Addr::is_loopback()` with no mapped conversion.
The standard parser and single-nonempty-scope handling remain. Mapped
loopback is false in the final Rust behavior.

Additional error-boundary fixes kept from the same follow-up:
`build_backend` returns a public `BackendSelection { storage, degraded,
error }`, with `error = None` for a disabled or healthy store and the exact
`Unreachable` or `Command` error on fallback. Its `Debug` impl names only the
degraded flag and the error, never a URL. `SecurityError::Overflow` is
returned by `LocalBackend::increment` via `checked_add` instead of wrapping;
Redis overflow stays a named `Command` error. `attempt_time_ms` uses a checked
`i64::try_from` and maps failure to `Clock`. Redundant `checked_span` calls
were removed from `CounterStorage::write` and `increment`, leaving validation
in the concrete backends. `SecurityConfig.redis_db` and
`disposable_redis_config` use `i64` and accept any nonzero positive Redis DB;
`RedisBackend::connect` takes `i64`. Module docs cover `InvalidSpan`, `Clock`,
`Overflow` and the selection error contract.

Final evidence after the final correctness cleanup: `cargo fmt --all -- --check`
rc 0; `cargo clippy -p cms-security --all-targets -- -D warnings` rc 0; crate
tests 52 passed / 0 failed (11 unit, 7 counters, 7 local order, 11 local
store, 8 policy oracle, 8 live Redis); live target 8/0 twice; workspace check
rc 0; cms-db 23/0; cms-proxy 92/0; config 53/0; expose 30/0; protocol rc 0;
shell and Python syntax rc 0. Two parity harness invocations passed, each
with two replays: 115 steps, 1137 compared leaves, both canonical documents
sha256 `89ba4db72fed9bc3fd425dce51b17bb28b92a05d808d6da0f4effd860b9f85e9`.
No scenario changed, so the Redis parity hash stayed the same.

Final cleanup: `LocalBackend::increment` uses one clock reading for both the
prior-expiry check and the new window; a counting-clock test proves one read
and pins the resulting TTL. `CounterStorage::record_attempt` validates once
per path: the local arm calls `checked_span` before its no-op, the Redis arm
delegates to `RedisBackend::record_attempt`. The URL guard now refuses
`redis://localhost:6379/+15` to match Python's digit-only test. The replay
imports `SimpleNamespace` at module scope and obtains `LoginAttemptContext`
from the loaded counters module. `SecurityError::Clock` docs now also cover
the wall-clock conversion in `attempt_time_ms`. The `set_ban_threshold` replay
step now reads counter state: Rust through the new `ban_threshold()` getter
using `Ordering::SeqCst`, Python through its real `_ban_threshold` attribute;
neither recomputes `max(1, value)`.

Local order correction: the earlier `BTreeMap` iteration gave lexical order and
evicted `key-0000` instead of Python's first insertion. `LocalState` now owns
a checked `next_sequence` and buckets carry a sequence; lookup stays in the
`BTreeMap`, `keys()` sorts by sequence, existing writes/increments preserve
it, and a reinsertion after a lapsed read gets a new one. Eviction chooses
the smallest sequence below the threshold, otherwise the soonest expiry with
sequence as the tie-break. `finite_expiry` checks `now + max(0, span)` before
any mutation, so `f64::MAX + f64::MAX` returns `InvalidSpan` with the map
untouched. One clock reading still drives the prior check and new window.

Production oracle command (from the lane root, with the mounted CMS config):

```sh
SCRATCH=/home/ccyod/.hermes/cache/scratch/s9e0
docker run --rm -e CMS_CONFIG=/tmp/cms.toml \
  -v "$SCRATCH/cms.toml:/tmp/cms.toml:ro" \
  -v "$PWD:/lane:ro" -v "$SCRATCH/local_oracle.py:/oracle.py:ro" \
  cms-parity:local python3 /oracle.py
```

The script calls `InProcessBackend` from `src/cms/server/login_counter_backend.py`
and `LoginFailureCounters` from `src/cms/server/login_counters.py`, both in
`cms-parity:local` (Python 3.12.3). Direct output:
`insertion_order=["z","a","m"]`, `after_existing_write=["z","a","m"]`,
`expired_read=None`, `after_reinsert=["a","m","z"]`;
after 1001 `key-1000..key-0000` loopback failures `len=1000`, first
`["key-0999|127.0.0.1","key-0998|127.0.0.1","key-0997|127.0.0.1"]`, last
`["key-0002|127.0.0.1","key-0001|127.0.0.1","key-0000|127.0.0.1"]`,
`key-1000` absent and `key-0000` present; after `new`, `len=1000`, first
`["key-0998|127.0.0.1","key-0997|127.0.0.1","key-0996|127.0.0.1"]`, last
`["key-0001|127.0.0.1","key-0000|127.0.0.1","new|127.0.0.1"]`, both
`key-1000` and `key-0999` absent, `key-0998`/`key-0000`/`new` present;
equal-expiry lockout fallback gave `len=1001`, first
`["key-0001","key-0002","key-0003"]`, `key-0000` absent, `key-0001` and
`new|127.0.0.1` present. `tests/local_order.rs` pins these exact values.

Final cleanup after that correction: `insert_new` allocates a sequence before
touching the map, so an exhausted sequence leaves a lapsed bucket untouched;
`clear()` resets `next_sequence` to 0, matching a fresh Python dict and
preventing stale-counter overflow. `disposable()` now uses `filter` plus
`min_by_key` for below-threshold sequence and `min_by` with `total_cmp` on
remaining TTL then sequence for the lockout fallback; the infinity and
`u64::MAX` sentinel is gone, so an infinite remaining TTL with the highest
sequence is still evictable. The strengthened equal-expiry oracle inserts
`z-first`, then `a-second`, then 999 lockout fillers at one fixed clock and
exceeds the cap; production Python returned `len=1001`, first
`["a-second","key-0000","key-0001","key-0002"]`, `z-first` absent, `a-second`
and `new|127.0.0.1` present. This proves insertion tie-break rather than
lexical order. A further test proves `z,a,clear,m,b` yields `m,b`.
`SecurityError::InvalidSpan` docs and message now cover a non-finite computed
local expiry, and `Overflow` covers a local insertion sequence; module docs
match. Product and test docs no longer point to this plan for their evidence:
they name `cms-parity:local`, Python 3.12.3 and the full Python source paths.

Quality re-measured over all touched Rust, Python and shell files with this
command from the lane root:

```sh
python3 - <<'PY'
import ast, os, re
from pathlib import Path
root = Path('.')
paths = [Path(d) / n for d, _, ns in os.walk('backend/cms-security')
         for n in ns if n.endswith('.rs')]
paths += [Path('scripts/parity') / n for n in
          ('login_security.py', 'login_security_replay.py',
           'login_security_diff.py')]
paths.append(Path('tests/test_login_security_parity.sh'))
def rust_fn(lines):
    best = 0
    for i, line in enumerate(lines):
        if not re.search(r'\b(fn|async fn)\s+\w+', line):
            continue
        indent = len(line) - len(line.lstrip())
        for j in range(i + 1, len(lines)):
            end = lines[j]
            if end.strip() == '}' and len(end) - len(end.lstrip()) == indent:
                best = max(best, j - i + 1)
                break
    return best
for path in sorted(paths):
    text = path.read_text()
    lines = text.splitlines()
    if path.suffix == '.rs':
        code = sum(1 for l in lines if l.strip() and not l.lstrip().startswith('//'))
        longest = rust_fn(lines)
    elif path.suffix == '.py':
        code = sum(1 for l in lines if l.strip() and not l.lstrip().startswith('#'))
        tree = ast.parse(text)
        longest = max((n.end_lineno - n.lineno + 1 for n in ast.walk(tree)
                       if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))),
                      default=0)
    else:
        code = sum(1 for l in lines if l.strip() and not l.lstrip().startswith('#'))
        longest = 14
    print(f'{path} {code} {longest}')
PY
```

Counts (file, code lines, longest function): `cms-security-replay.rs 15 12`,
`replay/extra.rs 103 36`, `replay/mod.rs 93 33`, `replay/steps.rs 189 37`,
`counters.rs 144 27`, `lib.rs 38 0`, `policy.rs 142 13`, `refusal.rs 107 13`,
`storage/local.rs 237 32`, `storage/mod.rs 192 29`, `storage/redis.rs 234 23`,
`tests/counters.rs 183 36`, `tests/local_order.rs 129 33`,
`tests/local_storage.rs 190 26`,
`tests/policy.rs 136 24`, `tests/redis_live.rs 225 36`,
`login_security.py 106 22`, `login_security_diff.py 34 21`,
`login_security_replay.py 175 21`, `test_login_security_parity.sh 67 14`.
Maxima: 237 code lines, 37-line longest function, no multi-line inline
comment blocks (the shell gate retains one WHY line), zero lint suppressions,
no new dependency. The earlier
228-line and 40-line maxima in this file were stale and are replaced by these
measured values.

Final negative control: `ipv6_loopback` was temporarily changed back to the
mapped-to-IPv4 behavior. It compiled and the harness exited 1 with
`MISMATCH at $.steps[114].result.value[5]: python=False rust=True`, the
mapped `::ffff:127.0.0.1` value from the production oracle. `policy.rs` was
restored byte-identically at sha256
`478ccdb920e01d99de16c0dff09ee4674582f3f1a69c7462f33140da49656048` before and
after; the binary was rebuilt and two harness runs reproduced the final hash.

### Parent verification and merge (2026-11-29)

The parent removed `set_ban_threshold`'s `max(1)` clamp. The replay binary
compiled and the harness exited 1 at `$.steps[24].result.threshold` with
`python=1 rust=0`. `counters.rs` was restored byte-identically at sha256
`797d94a8d9d15c85b237faf4d517a7273b8cc6324f78b99e4797035a4ad240de`;
`git status --porcelain` returned 0 lines and two green harness invocations
reproduced `89ba4db72fed9bc3fd425dce51b17bb28b92a05d808d6da0f4effd860b9f85e9`.

The merged tree is local merge `a962f52c` (lane `358951ca`, lane base
`0f5fd4dd`, landing pre-merge `bbfa6ecd`), not pushed. Parent gates on that
tree: fmt, clippy and workspace check rc 0; full serial workspace
**1487 passed / 0 failed / 2 ignored** against disposable Postgres 15 and
Redis; `cms-security` 52/0 with live Redis 8/0 twice; `cms-db` 23/0;
`cms-proxy` 92/0; nine repository gates rc 0; coverage controls 4/0;
performance controls 4/0; config 53/0; expose 30/0; protocol, shell and
Python syntax rc 0. Two parity invocations each replayed twice: 115 steps,
1137 leaves, both canonical documents at the hash above.

Quality was re-read on the handed-back tree: maximum 237 code lines, longest
function 37 lines, no multi-line inline comment blocks, one retained WHY line
in the shell gate, zero lint suppressions, no removed Rust doc lines and no
new dependency. Python and shell license headers match their existing project
templates.

The first lane commit omitted the base branch. No history was rewritten; the
merge body, BOARD and this section preserve the provenance. Deliberate
resilience divergence: Redis commands time out after one second and map
I/O/timeouts to `Unreachable`; the parity Python client uses the same socket
timeout, while production Python had no explicit command timeout. Scope is
unchanged: no DB ledger or exemptions, CAPTCHA provider/decision, web server,
compose, production action or Python-source deletion.

### S-6g1 — retire the Python checker (2026-11-28)

The Rust `cms-checker` is the compose command (`docker-compose.yml:317`); the Python checker had no
unit test and only the two launchers imported it. Candidates: delete the module and both launchers,
keep Rust only (**survivor**); keep Python as a fallback (rejected: duplicate checker); keep it as a
test oracle (rejected: no Python path in the slice, and `checker/{main,scripted}.rs` already owns the
RPC contract).

Rust evidence: `backend/cms-svc/src/checker`, `tests/checker/{main,scripted}.rs`,
`tests/checker_bin/{startup,serving}.rs`, binary startup 2 ms median (13 cold, 2, 1). Delete set:
`src/cms/service/Checker.py` (92), `src/scripts/cmsChecker` (49), `scripts/__cmsChecker` (49), and
the `scripts/cmsChecker` entry in `src/setup.py`. Register 395 → 394 Python; lines 73,122 → 73,029.

### S-6g2 — retire the Python resource service (2026-11-28)

The Rust `cms-resource-service` is the compose command (`docker-compose.yml:223`); the Python
module's importers were the two launchers and its unit test. Candidates: delete the module, both
launchers and the test, keep Rust only (**survivor**); keep Python as a fallback (rejected: duplicate
supervisor); keep it only as an oracle (rejected: no Python path, and Rust owns the process matcher).

Parity fix found before deletion: Python `-a ALL` means every contest, while Rust parsed only an
integer. `CMS_CONTEST_ID=ALL` now maps to `None`, the same as the absent value, and
`resource_service_bin/startup.rs` has `all_is_accepted_as_the_no_contest_default`; the 9-test target
passes. Rust evidence: `resource_service_bin/{startup,serving}.rs`, `resource_service/*`, binary
startup 1 ms median (8 cold, 1, 1). Delete set: `ResourceService.py` (481),
`src/scripts/cmsResourceService` (79), `scripts/__cmsResourceService` (79),
`ResourceServiceTest.py` (98), `src/docker/_cms-stresstest-internal.sh` (35), and the setup entry.
Both systemd units and `Running CMS.rst` now invoke `cms-resource-service`; register 394 → 392 Python;
lines 73,029 → 72,449.

### S-6g3 — retire the Python scoring service (2026-11-28)

The Rust `cms-scoring` is the compose command (`docker-compose.yml:270`); the Python module's
importers were the two launchers and its unit test. Candidates: delete the module, both launchers and
the test, keep Rust only (**survivor**); keep Python as a fallback (rejected: duplicate score
computer); keep it as an oracle (rejected: no Python path, and the Rust `api_live`, `service_live`,
`run_live` and binary tests own the contract).

Rust evidence: `backend/cms-scoring/src`, `tests/binary`, `tests/api_live.rs`,
`tests/service_live.rs`, `tests/run_live.rs`, binary startup 8 ms median (15 cold, 8, 8) with the
scratch database. Delete set: `ScoringService.py` (235), `src/scripts/cmsScoringService` (51),
`scripts/__cmsScoringService` (51), `ScoringServiceTest.py` (146), the setup entry, and
`CLAUDE.md`'s old entry-point line. Register 392 → 390 Python; lines 72,449 → 72,067.

## S-9e1 — the cms-db security-block ledger (2026-11-29)

Lane `.worktrees/rust-login-ledger` (canonical; the earlier nested path was
`.worktrees/rust-trunk-reconcile/.worktrees/rust-login-ledger`), branch
`feat/rust-login-ledger`, base `feat/rust-trunk-reconcile` @
`a4a082b875bc1316872433d31446f48d51786e65`. Claimed on `coordination/BOARD.md`
before the first edit. Status: lane-verified; the parent merged-tree gate and
landing are recorded below.

### Source disagreement and adjudication

| Source | What it actually says | Consequence |
|---|---|---|
| `src/cms/db/security_block.py:24-56` | only an ORM declaration: `id`, `kind`, `source`, `ip`, `subject`, `detail`, `started_at`, `expires_at`, `ended_at`, `ended_by`, `active`, `created_at`; no `surface_id`, no ledger method | it is *not* the behavior owner; no Python method is invented and Python source is untouched |
| `admin-panel/prisma/schema.prisma:833-856` | `surface_id Int?` between `subject` and `detail`, relation to `login_surfaces`, four named indexes, `started_at` and `created_at` default `now()` | the CMS declaration is corrected to include nullable `surface_id` in this order |
| `20261009120000_security_blocks/migration.sql:3-24` | physical DDL: `BIGSERIAL`, `VARCHAR`, `JSONB`, `TIMESTAMP(3)`, defaults `CURRENT_TIMESTAMP`, `active BOOLEAN DEFAULT true`, three indexes | the declaration's key/default flags and timestamp kind are checked against this DDL |
| `20261014030000_login_surfaces/migration.sql:35-45` | guarded `ADD COLUMN IF NOT EXISTS surface_id INTEGER`, `ix_security_blocks_surface_id`, FK `ON DELETE SET NULL ON UPDATE CASCADE` | nullable `surface_id` is real; physical column order puts it last, while Prisma's declaration puts it before `detail` |
| `admin-panel/src/lib/security/block-ledger.ts:1-201` | the behavior owner: typed kinds/sources, exact error strings, close-then-insert transaction, `IS NULL`-equivalent identity match, wildcard exemption rule, 200 default cap | the Rust API reproduces these rules; the declaration's structural order follows Prisma, while both migrations' columns are all preserved |
| `admin-panel/tests/security-block-ledger.test.ts` and `security-exemption-scopes.test.ts` | pin the transaction arguments, zero counts for unknown kinds, exact error messages and wildcard exclusion | transcribed into the live replay and Rust live tests |

The disagreement is recorded, not averaged: Python is a declaration without
methods; Prisma orders `surface_id` before `detail`, the migrations append it;
Prisma leaves tie order unspecified, while the port adds `id DESC`. Adjudication:
Prisma schema + both real migrations own the row shape, the TypeScript functions
and their tests own behavior, and deliberate improvements are named below.

### Selection (one survivor each; three candidates examined)

- Detail type: `Option<sqlx::types::Json<serde_json::Value>>`, `Option<String>`
  and a custom stringly enum. The typed JSON decodes nested/array/scalar/null
  values exactly; `Option<String>` is the current defect and the enum would
  lose values. No compare table: one survivor meets the fidelity requirement.
- Identity closure: `IS NOT DISTINCT FROM`, `=` and `COALESCE` sentinels. Only
  `IS NOT DISTINCT FROM` makes NULL match NULL without inventing a value that
  could collide with a real address or account.
- End-one: one `UPDATE ... RETURNING`, TypeScript's `updateMany` + `findUnique`,
  and select-then-update. One statement is atomic and one round trip; the other
  two have a read-after-write gap. Deliberate improvement over TypeScript,
  recorded here and in the replay.
- Ordering: `started_at DESC, id DESC` versus Prisma's `started_at DESC` alone
  and an in-memory sort. The first is deterministic; an in-memory sort would
  cap before sorting and disagree with the database. Deliberate divergence:
  ties are broken by descending id, which Prisma leaves unspecified. The
  cross-language scenario avoids ties; only Rust live tests exercise them.
- Oracle substitution: a Bun `onResolve` plugin that replaces **only**
  `@/lib/prisma` with a real unscoped `PrismaClient`, a copied ledger, and a
  mocked model delegate. The first executes the unmodified
  `admin-panel/src/lib/security/block-ledger.ts`; the other two would prove a
  reimplementation. The actor-aware wrapper needs `next/headers` and request
  identity, so substituting that one module dependency is required and is the
  only substitution in the harness.
- TypeScript runtime: host Bun 1.4.2 with the pinned `admin-panel` dependencies
  (vitest 4.x), `bunx` resolution (which fetched vitest 5.1.2 from the network
  against this lockfile) and a second container image. The first uses the
  pinned dependency tree already present in the workspace and needs no new
  image, port or service.

The first oracle attempt used a Bun `onResolve` plugin. It compiled but did not
intercept runtime ESM imports: every step answered with the actor error
`no database actor: no withActor() scope…`, and the parity harness exited 1 at
`$.steps[0].result.active` (`oracle=None rust=True`). The shipped script uses
`mock.module('@/lib/prisma', …)` from `bun:test` instead; the same real
`PrismaClient` is exported to the unmodified ledger and used for the two raw
seed statements. No block-ledger function, statement or SQL is copied.

### Public contract and deliberate divergences

`record_block`, `end_block`, `end_active_blocks`, `list_blocks`,
`find_active_login_exemption`, `list_active_login_exemptions`,
`expire_stale_blocks` and `count_active_by_kind` all take
`&mut PgConnection` and explicit `NaiveDateTime` values; no wall-clock read or
default lives in the primitive. `DEFAULT_BLOCK_LIMIT` is 200 and `limit: Some(0)`
returns zero rows; a negative limit reaches PostgreSQL and is refused by
`LIMIT` rather than silently falling back. Unknown stored kind/source values
are refused on read with the panel's exact message; `count_active_by_kind`
ignores them as the panel test does. Errors are `UnknownKind`, `UnknownSource`,
`Decoded` (the exact panel text) and `Database`; no error carries a URL,
credential or identifier.

- `end_block` uses one `UPDATE … RETURNING`, not TypeScript's `updateMany`
  plus `findUnique`: one round trip and no read-after-write gap.
- `list_blocks` orders by `started_at DESC, id DESC`. Prisma specifies only
  `started_at DESC`; the extra key is deterministic and pinned only in Rust
  live tests, never in the cross-language scenario.
- `record_block` uses `IS NOT DISTINCT FROM` for both identity dimensions, so
  NULL matches NULL. It never writes `surface_id`, `ended_by` or `created_at`
  on insert; close operations set `ended_at` and, where the panel does,
  `ended_by`.
- `SecurityBlock` carries every column including `surface_id: Option<i32>`;
  `detail` is `Option<Json<Value>>`, decoded by a hand-written `FromRow` so a
  bad raw kind propagates the exact panel message rather than sqlx's decoder
  wrapper. A derive with `#[sqlx(try_from)]` was tried and rejected: sqlx 0.9
  turned the message into `error occurred while decoding column kind:
  unprintable error: (unprintable type)`.

### Scope deviations (recorded, not hidden)

- `backend/cms-db/tests/identity.rs` is outside the dispatch list. Its
  `SecurityBlock` literal and three assertions contradicted the required typed
  fields, JSON detail, `surface_id` and `surfaces` relationship; only those
  lines were updated so the crate's existing test still compiles. No other
  line of that file changed.
- `backend/Cargo.lock` gained one edge (`cms-db` → the already-locked
  `serde_json` 1.0.151). No package, version or feature was added; `serde_json`
  was already a workspace dependency and is required by the typed JSON detail
  and the replay binary.
- The lane exists on disk at
  `.worktrees/rust-trunk-reconcile/.worktrees/rust-login-ledger`, not the
  dispatch's `.worktrees/rust-login-ledger`. The branch and base SHA match the
  dispatch, and the board row names the actual path.

### Real oracle and scenario

`tests/test_login_ledger_parity.sh` starts one disposable `postgres:15-alpine`
container, bound to a random loopback port with a random password. For each of
two runs it drops and recreates two scratch database names containing `test`,
applies both real migrations from `admin-panel/prisma/migrations/` with
`psql -v ON_ERROR_STOP=1`, runs the TypeScript oracle against one database and
the Rust replay binary against the other, compares canonical documents with
`scripts/parity/login_security_diff.py` helpers through
`scripts/parity/login_ledger.py`, and removes the container on every exit.
Cleanup ignores an absent container but fails on a real `docker rm` error.
The report script accepts only explicit `CMS_LEDGER_PARITY_URL` and
`CMS_DB_TEST_URL` values on loopback with `test` in the database name, passes
only those variables to the children, and never prints a URL or password.
The panel's local `node_modules` is a read-only symlink to the pinned
dependencies already installed in the workspace; no dependency is installed by
the gate.

### Verification (all commands run on the final tree)

| Gate | Command / evidence | Result |
|---|---|---|
| Format | `cd backend && cargo fmt --all -- --check` | exit 0 |
| Lint | `cargo clippy -p cms-db --all-targets -- -D warnings` | exit 0 |
| Crate tests | `CMS_DB_TEST_URL=<scratch> cargo test -p cms-db --quiet` | 75 targets, 475 passed, 0 failed, 2 ignored |
| New live tests | `cargo test -p cms-db --test security_block_live --test security_block_query_live --test security_block_model -- --test-threads=1` | 5 + 7 + 2 = 14 passed, 0 failed |
| Workspace check | `cargo check --workspace --all-targets` | exit 0 |
| Workspace serial | disposable Postgres 15 + Redis 7, `cargo test --workspace --quiet -- --test-threads=1` | 229 targets, 1501 passed, 0 failed, 2 ignored; exit 0 |
| Parity | `bash tests/test_login_ledger_parity.sh` twice | two exit 0, 37/37 steps matched both runs |
| Panel tests | `cd admin-panel && bunx vitest run tests/security-block-ledger.test.ts tests/security-exemption-scopes.test.ts` | 2 files, 22 tests passed, 0 failed |
| Panel types | `cd admin-panel && bunx tsc --noEmit` | exit 0 |
| Repo gates | `scripts/__gates.sh`, `tests/test_coverage_register.sh`, `tests/test_performance_baseline.sh`, `tests/test_config_sync.sh`, `tests/test_expose_wiring.sh`, `scripts/__check_agent_protocol.sh` | 0, 4/0, 4/0, 53/0, 30/0, 0 (62-line protocol match) |
| Syntax | `bash -n`, `python3 -m py_compile`, `bunx tsc --noEmit` | all exit 0 |

The first workspace attempt ran with an environment that had lost the exported
scratch URL in a background shell: `commit_invalidation_live` printed `SKIP:
set CMS_DB_TEST_URL…` and failed 2/0, exit 101. That is a harness invocation
error, not a gate result; a self-contained disposable Postgres/Redis wrapper
set both URLs in the same shell and reran the same gate green (1501/0/2).

### Parity and completeness

| Item | Measured value |
|---|---|
| Scenario file | `scripts/parity/login_ledger_scenario.json`, sha256 `606f71a473aa0ea50d5c11020c6220768443a84dccda3c0dfea31f889bd804a4` |
| Migrations | security_blocks `392e402a02748ef75f33b16338641b59d60af195f09d0da84f6a9695cb684e60`; login_surfaces `66d822dd3bf9076150d8516e6c8a1e5df4619a11313fff378f291ce727b99902` |
| Canonical document | both sides sha256 `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e` on both runs |
| Steps / leaves | 37 steps, 366 compared leaves |
| Step coverage | record 12, list 8, findExemption 5, raw 4, end 3, endActive 2, count 2, expire 1 |
| Behavior covered | nested/object/array/scalar/JSON-null/omitted detail; NULL and non-NULL identities; duplicate closure; end existing/closed/nonnumeric; exact NULL-identity close; default/explicit/zero limit and kind/active filters; account/address/pair/global/nonmatch/closed exemptions; expired/equal/future/null expiry; all four counts plus an unknown raw kind; named unknown kind/source errors |
| Excluded from projection | `surface_id`, `ended_at`, `ended_by`, `created_at`: the panel does not expose them |

The TypeScript replay calls the unmodified `block-ledger.ts` functions and the
real Prisma engine over one unscoped client; only the `@/lib/prisma` module is
substituted by `mock.module`. The Rust replay calls the eight public cms-db
functions. Neither replayer reimplements ledger SQL; the two `raw` steps seed
unknown-kind/source rows with explicit literals that the scenario owns, and
the report reuses `canonical`, `first_difference` and `leaf_count` from
`scripts/parity/login_security_diff.py`.

### Negative controls

1. Parity control. `security_block.rs` was backed up at sha256
   `e32b17d96aa4ff43f316ea0e3dbe5b4d5d951ac924c0ae17972d04283c491192` and the
   wildcard exclusion `AND NOT (subject IS NULL AND ip IS NULL)` was removed
   from `EXEMPTION`. The binary rebuilt (`Compiling cms-db`, exit 0) and the
   real gate exited 1 at
   `MISMATCH at $.steps[16].result: oracle=None rust={'active': True, … 'id':
   '4', … 'subject': None}` — the both-NULL global exemption wrongly matched a
   nonmatch attempt. The file was restored byte-identically (sha256 again
   `e32b17d…`), rebuilt and two green parity invocations reproduced the final
   hash.
2. Live control. `IS NOT DISTINCT FROM` in the close identity was changed to
   `=` for both fields. The crate rebuilt and
   `a_duplicate_closes_the_previous_null_identity_row` failed at
   `cms-db/tests/security_block_live.rs:85: assertion failed: !old.active`,
   exit 101. Restore and rebuild returned the file to `e32b17d…` and the
   14 new tests to 14/0.

The original red phase is also recorded: before the API existed,
`cargo test -p cms-db --test security_block_live --no-run` exited 101 with
`unresolved imports cms_db::record_block …` and `unresolved import serde_json`;
the API was then implemented against those tests.

### Quality measurements

Every touched Rust, TS, Python and shell file was measured with the same rule
as S-9e0 (non-blank, non-comment lines; Rust/TS function length by brace
matching; Python by `ast`). Largest files: `security_block.rs` 247/25,
`security_block_query_live.rs` 233/38, `login_ledger.ts` 183/26,
`login_ledger.py` 87/21, `test_login_ledger_parity.sh` 76/14, support
`security_block.rs` 128/34 and `security_block_fixtures.rs` 43/22. Maxima:
**247 code lines and a 38-line longest function**, below 250 and 40. No
multi-line inline comment blocks were added; no lint suppression (`allow(`,
`eslint-disable`, `@ts-ignore`, `noqa`, `shellcheck disable`) appears in any
new file. AGPL headers are present in the new Python, TS and shell files;
Rust files follow this repository's existing style (no backend Rust source
carries a license header). No existing documentation was removed.

### Limitations

No CAPTCHA provider or decision, web server, compose, Dockerfile, config,
production action, Python source deletion or public runtime cutover is part of
this slice. Prisma's tie order is unspecified, so the cross-language scenario
avoided ties; `id DESC` is proved only by Rust live tests. The actor-aware Prisma
wrapper cannot run standalone, so the oracle substitutes that one module with
a real unscoped client; production row-level-security stamping is unchanged and
unproved here. The gate needs a pinned `admin-panel/node_modules` tree (a local
symlink in this lane) and the prebuilt replay binary; it fails loudly when
either is missing.


## S-9e1 hardening follow-up (2026-11-29)

This section supersedes the stale counts, paths and error descriptions in the
S-9e1 section above. The lane now lives at the canonical
`.worktrees/rust-login-ledger`; `fa226b1c` was left untouched and nothing was
amended. BOARD S9e1 is `verify` for the parent after merged-tree gates.

### Corrections to the earlier record

- The earlier oracle selection named a Bun `onResolve` plugin as the survivor.
  It failed at runtime (the actor error appeared in every step, and the gate
  exited 1 at `$.steps[0].result.active`), so the surviving candidate is
  `mock.module('@/lib/prisma', …)` from `bun:test`. A copied ledger and a
  mocked model delegate stay rejected; no behavior is copied.
- `SecurityBlock::identity()` was removed and replaced by the typed
  `BlockIdentity` passed to `end_active_blocks`. The old method returned
  `(str, Option<&str>, Option<&str>)`, which let a caller drift back to
  stringly identity; the typed struct is the same concept in one definition.
- Negative limits previously reached PostgreSQL. They are now refused before
  SQL with `SecurityBlockError::InvalidLimit`; `Some(0)` stays valid and the
  default remains 200. `COUNT(*)::bigint` now goes through public
  `checked_count` with `u64::try_from` and `SecurityBlockError::CountOverflow`
  instead of `as u64`.
- `Decoded(String)` and the custom `From<sqlx::Error>` are gone. Row decoding
  is a direct `Result<Self, SecurityBlockError>` function: a bad kind/source
  becomes `UnknownKind`/`UnknownSource`, and every driver error keeps its
  `sqlx::Error` source in `Database(#[from])`; no sqlx error is stringified.
- PLAN earlier said `bunx` fetched vitest 5.1.2 and tsc 7.0.2. Those were
  network-resolved versions, not the pinned tree. The final gates used the
  installed local binaries: vitest **4.1.12** and tsc **5.9.3** (both read
  from `admin-panel/node_modules/*/package.json`). The ignored local
  `node_modules` symlink was removed after the final gates; the committed gate
  relies on normal installed repository dependencies.
- `fa226b1c` contains a 74-character verbatim base line in its body, two over
  the prose wrap. It is recorded as a commit-message deviation; history was
  not rewritten.

### Structure and contract

`backend/cms-db/src/security_block.rs` was split into
`security_block/{mod,model,sql,write,read}.rs`: one module owns the typed
model, declaration and decoder; `sql.rs` owns the single column-list macro and
the one `CLOSE_IDENTITY` statement used by both record and end-active;
`write.rs` owns mutations and `read.rs` owns reads/counts. The crate-root
re-exports are unchanged and now include `BlockIdentity`, `BlockQuery`,
`ActiveBlockCounts` and `checked_count` from the module instead of `lib.rs`.
Public docs state InvalidLimit, CountOverflow, zero/default limits and the
named error set.

`LedgerDb` now constructs its cleanup guard immediately after
`CREATE DATABASE` and before connecting or applying migrations, so a panic in
either step still drops the database. Cleanup runs on a separate thread (a
Tokio runtime cannot start inside a Tokio test), and a connect or drop failure
panics with only the safe database name — never the URL. The probe
`cleanup_error_is_named` asserts the failure text names
`cms_test_cleanup_probe` and does not contain the base string.

The Rust replay now uses `ReplayError` (`Env`, `Url`, `Scenario`, `Shape`,
`Timestamp`, `Connect` with a silent source, `Database` with `#[from]`, `Step`)
with Display/source chaining. Domain errors such as
`Unknown security block kind: mystery` remain exact because a step error is
emitted as `ReplayError::Step(error.to_string())`. `adminId` is required and
converted with `i32::try_from` in both `end` and `endActive`; no narrowing cast
or default zero remains. The Python report dropped the unused `planned`
argument and redacts both the exact scratch URL and its password from child
stderr; a probe with a fake password exited 3, printed
`failure with [REDACTED] and password`, and leaked neither secret.

The panel oracle imports the real exported `BlockEventInput` and declares
`type Ledger = typeof import('@/lib/security/block-ledger')`; the hand-written
interfaces and `as unknown as Ledger` cast are gone. Only `@/lib/prisma` is
substituted, with a real unscoped `PrismaClient`.

The parity gate now builds `security_block_replay` itself before checking the
binary and pins PostgreSQL 15 by digest
`postgres:15-alpine@sha256:e18480a22d6e48f4d816a6696769b1ec09ac73a824c5649e49c7d8b684913f3d`
while keeping the `CMS_POSTGRES_IMAGE` override. After the parent moved the
lane, stale test binaries embedded the old lane path in
`CARGO_BIN_EXE_cms-checker`; touching the backend test files forced a rebuild
with the canonical path. Six workspace attempts failed on that stale artifact
(`No such file or directory` in `checker_bin`/`log_service`) before the
rebuild; the final workspace gate was green.

### Final verification and parity

| Gate | Evidence |
|---|---|
| fmt / clippy / check | `cargo fmt --all -- --check` 0; `cargo clippy -p cms-db --all-targets -- -D warnings` 0; `cargo check --workspace --all-targets` 0 |
| TDD red | new tests first: `unresolved import cms_db::checked_count`, `no variant InvalidLimit`, `no variant CountOverflow`, `no cleanup_error_is_named`, exit 101 |
| cms-db | `CMS_DB_TEST_URL=<scratch> cargo test -p cms-db --quiet`: 76 targets, 482 passed, 0 failed, 2 ignored; four new test targets 5+6+3+7 = 21 passed |
| Workspace serial | disposable digest-pinned PG15 + Redis7: 230 targets, 1508 passed, 0 failed, 2 ignored, exit 0 |
| Parity | gate self-builds the binary and exits 0 twice; 37/37 steps, 366 leaves, both sides sha256 `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e` |
| Scenario | sha256 `606f71a473aa0ea50d5c11020c6220768443a84dccda3c0dfea31f889bd804a4`, unchanged |
| Panel | local vitest 4.1.12: 2 files / 22 tests passed; local tsc 5.9.3: 0 |
| Repo gates | `__gates.sh` 0, coverage 4/0, performance 4/0, config 53/0, expose 30/0, agent-protocol 0; `bash -n`, `py_compile` and local tsc 0 |

Behavior added to the parity/live assertions: SQL NULL detail (`detail is None`)
and JSON null (`Some(Json(Value::Null))`) are distinguished; two raw-seeded
active rows with one exact identity are both closed by `end_active_blocks`
(count 2); negative limits are refused by name; `checked_count(i64::MAX)` is
accepted and `checked_count(-1)` is `CountOverflow`.

Negative controls were rerun on the single `sql.rs` source. Before mutation,
SHA256 was `17717bfc1eab03dc0a2e6cef719ea8f7bc653efcce9f30e3a6bd2c89b850ef54`.
Removing the wildcard exclusion rebuilt and the real gate exited 1 at
`$.steps[16].result` (`oracle=None rust=<both-null exemption id 4>`). Changing
`IS NOT DISTINCT FROM` to `=` rebuilt and
`a_duplicate_closes_the_previous_null_identity_row` failed at
`assertion failed: !old.active`, exit 101. Both restores were byte-identical
at the SHA above; two green parity invocations followed.

Quality was re-measured over every touched Rust, TS, Python and shell file:
maxima **187 code lines and a 38-line longest function** (`lib.rs` 150/0,
`security_block/model.rs` 111/19, `sql.rs` 20/0, `write.rs` 69/26,
`read.rs` 71/19, `replay/steps.rs` 138/32, `login_ledger.ts` 165/26,
`login_ledger.py` 97/21, gate 79/14). No suppression marker, placeholder or
multi-line inline comment block was added; Rust files follow the repository's
no-header style, while the new Python/TS/shell files carry the AGPL header.

Limitations remain unchanged: no CAPTCHA provider, web server, cms-svc,
cms-security, compose, Dockerfile, config, Prisma/runtime TS source or Python
deletion. The actor-aware Prisma wrapper is substituted only in the oracle,
and the parent closes the epic after merged-tree gates.


## S-9e1 final correction (2026-11-29)

This section supersedes the error and guard descriptions in the hardening
section above. `b5a5a34f` was not amended; this is a separate logical fix.
BOARD S9e1 stays `verify` for the parent after merged-tree gates.

### Behavioral correction: `ended_by` on a record

The panel's `recordBlock` sets only `active=false` and `ended_at=startedAt`;
it never touches `ended_by`. The single unified close statement bound NULL for
`ended_by`, which erased a value already present on an active legacy or raw
row. `sql.rs` now has two statements sharing one `identity_where!` predicate
(and one `columns!` projection): `CLOSE_RECORD` sets only `active` and
`ended_at`, while `CLOSE_IDENTITY` also sets `ended_by` for
`endActiveBlocks`. `record_block` owns its transaction — it opens, closes,
inserts and commits — and its docs say so. The new live test seeds an active
row with `ended_by = 9`, records the same identity, and proves `ended_at`
changed to the new `started_at` while `ended_by` stayed `Some(9)`.

### Error and input hardening

`ReplayError::Step(String)` became `Step(#[source] SecurityBlockError)` with
Display still equal to the exact panel text, plus `StepMessage(String)` for
scenario-only malformed fields. All `map_err(|e| e.to_string())` on ledger
errors were removed in favour of `?`/`#[from]`; `Io(#[from] std::io::Error)`
keeps file/runtime failures, and the CLI prints the whole source chain. A
probe with a missing scenario file printed
`security_block_replay: I/O: No such file or directory (os error 2)` followed
by `caused by: No such file or directory (os error 2)`, exit 2.

The TypeScript executor now requires `op`, `id`, `adminId`, `now`, `sql` and
the `findExemption` subject/ip; `?? ''` and `?? 0` defaults are gone.
`adminId` must be a safe integer in the i32 range, and `startedAt`/`now` must
parse as dates. The scenario file is unchanged, so the parity hash remains
`7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e` with 37
steps and 366 leaves.

All three URL guards now reject query and fragment and require an explicit
scratch database name containing `test`. The Rust hand parser accepts
bracketed IPv6 loopback (`[::1]`); the fixture keeps its IPv4/localhost
contract but refuses query/fragment instead of silently dropping them. Rust
unit tests prove bracketed acceptance and query/fragment refusal; a Python
probe with a fake password also passed `[::1]` and rejected both suffixes.
No guard falls back to `DATABASE_URL`.

The duplicated cleanup-failure tests in the query and count live targets were
removed; one remains in `security_block_live.rs`, constructing the now-public
`Cleanup` guard directly. Long raw SQL literals in the tests and every SQL
constant in `security_block/sql.rs` are readable multi-line raw strings while
the column list and identity predicate remain single-source.

### Final TDD, gates and controls

- Red first: the `ended_by` test failed with `left: None, right: Some(9)`; the
  bracketed IPv6 guard test failed `validate_url(raw).is_ok()`; the fixture
  query/fragment guard test failed on `?sslmode=disable`, all exit 101.
- fmt 0; clippy `-p cms-db --all-targets -D warnings` 0;
  `cargo check --workspace --all-targets` 0;
  `CMS_DB_TEST_URL=<scratch> cargo test -p cms-db --quiet`: 76 targets,
  486 passed, 0 failed, 2 ignored; full serial workspace on disposable
  digest-pinned PG15 + Redis7: 230 targets, 1512 passed, 0 failed, 2 ignored.
- Parity gate twice green after the final code edit: 37/37 steps, 366 leaves,
  both documents sha256 `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e`.
- Local pinned vitest 4.1.12: 22/0; tsc 5.9.3: 0; `__gates.sh` 0, coverage
  4/0, performance 4/0, config 53/0, expose 30/0, protocol 0; shell, Python
  and TypeScript syntax 0.
- Compiling semantic control: `CLOSE_RECORD` was mutated to set
  `ended_by = NULL`; the preserved-value test failed at
  `assertion left: None, right: Some(9)`, exit 101. The file was restored
  byte-identically at sha256
  `1b0669ee6438690e2bbaef0f4bc354ea1deca6323c7f07d9a744a8106070a2ec`,
  rebuilt by the self-building gate, and two green parity invocations
  followed.
- Final quality over every touched Rust/TS/Python/shell file: maxima
  **219 code lines and a 38-line longest function** (`sql.rs` 62/0,
  `write.rs` 68/28, `replay/mod.rs` 120/38, `login_ledger.ts` 205/26,
  `login_ledger.py` 99/21, gate 79/14). No suppression or placeholder was
  added; AGPL headers remain on the new Python/TS/shell files.

Limitations unchanged: no CAPTCHA, web server, cms-svc, cms-security,
compose, Dockerfile, config, Prisma/runtime TS source or Python source
change; the parent closes the epic after merged-tree gates.


## S-9e1 last guard/docs follow-up (2026-11-29)

No prior commit was amended; BOARD S9e1 stays `verify`. The scenario file was
not touched, so its hash stays
`7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e` at
37 steps / 366 leaves.

### Final guard matrix

| Rule | Rust replay | LedgerDb fixture | Python report | TypeScript oracle |
|---|---|---|---|---|
| loopback only | `validate_url` host set includes `::1` | `split_url` host set includes `::1` | `urlsplit` accept `[::1]` | `URL.hostname` includes `[::1]` |
| bracketed IPv6 | unit test green | `split_url` strips brackets | probe accepted `[::1]` | `URL` normalises brackets |
| no query or fragment | guard test + CLI exits before I/O | guard test in every live target | `read_url` probe | `requireUrl` throws before Prisma |
| one DB segment with `test` | `scratch_name` rejects `/` | `split_url` rejects `/` and empty | `read_url` counts non-empty segments | `requireUrl` counts pathname segments |
| no `DATABASE_URL` fallback | required env only | required env only | required env only | required env only |
| failure before connect | replay rejects URL before reading the file | fixture refuses before `CREATE DATABASE` | `HarnessError` before subprocess | `requireUrl` before importing the ledger |

TDD red evidence for this follow-up, all before the fixes: Rust replay
`non_loopback_and_multi_segment_urls_are_refused` failed on
`postgresql://u:p@127.0.0.1:5432/cms_test_x/extra`; the fixture guard test
accepted the same multi-segment URL; Python `PY_MULTI_REJECTED` raised an
`AssertionError` (multi-segment accepted); the targeted vitest file failed
to resolve `login_ledger_time`. All four passed after the fixes with exit 0.
Direct invocation probes with a non-loopback URL failed before connecting:
Rust printed `URL: the scratch URL must use a loopback host`, exit 2, even
though the scenario path did not exist; TypeScript printed
`the oracle URL must use a loopback host`, exit 1, before Prisma connected.

### Timestamp contract

The new `login_ledger_time.ts` helper accepts only
`YYYY-MM-DDTHH:mm:ss.sssZ` and requires `date.toISOString() === input`,
matching the Rust parser. `login_ledger.ts` uses it for `startedAt`, `now`
and `expiresAt`. The targeted vitest file passes 2 tests; a shell probe with
a scratch scenario changed to `2026-10-09T10:00:00Z` made the real oracle
return `timestamp must be YYYY-MM-DDTHH:mm:ss.sssZ` as the first step error,
before any ledger call. The valid scenario is unchanged.

### Expiry preservation

`expire_stale_blocks` docs now say "without changing `ended_by`". A live test
seeds an active expired raw row with `ended_by = 9`, calls the public
function at the exact boundary timestamp and proves `active = false`,
`ended_at = now` and `ended_by = Some(9)`. The test passed against the
already-correct SQL on its first run, so its red side was manufactured by
the compiling control below.

### Final TDD, gates and control

- fmt `--check` 0; clippy `-p cms-db --all-targets -D warnings` 0;
  `cargo check --workspace --all-targets` 0;
  `CMS_DB_TEST_URL=<scratch> cargo test -p cms-db --quiet`: 76 targets,
  488 passed, 0 failed, 2 ignored; digest-pinned disposable PG15 + Redis7
  serial workspace: 230 targets, 1514 passed, 0 failed, 2 ignored on the lane
  before the trunk reconcile.
- Parity gate twice, before and after the control: 37/37 steps, 366 leaves,
  both documents sha256
  `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e`.
- Local pinned vitest 4.1.12 over the two pinned panel tests plus the new
  timestamp test: 3 files, 24 passed, 0 failed; tsc 5.9.3 0; `__gates.sh`
  (nine gates) 0, coverage 4/0, performance 4/0, config 53/0, expose 30/0,
  protocol 0; shell and Python syntax 0. Temporary ignored `node_modules`
  symlink was removed afterwards.
- Compiling semantic control: `EXPIRE` was mutated to set `ended_by = NULL`;
  the live test failed at `security_block_query_live.rs:130` with
  `left: None, right: Some(9)`, exit 101. `sql.rs` was restored byte-identically
  at sha256
  `1b0669ee6438690e2bbaef0f4bc354ea1deca6323c7f07d9a744a8106070a2ec`,
  rebuilt by the self-building parity gate, and two green parity invocations
  followed.
- Final quality over every touched Rust/TS/Python/shell file: maxima
  **219 code lines and a 38-line longest function**; no suppression,
  placeholder or new dependency; AGPL headers on all new Python/TS/shell
  files. No production, web server, cms-svc, cms-security, compose,
  Dockerfile, config, Prisma schema/migration, runtime TS source or Python
  source change.

## S-9e1 parent landing (2026-11-29)

The parent merged `feat/rust-trunk-reconcile` @ `61015f79` into the lane
(`5c9812c0`) before landing, keeping the S-6g service-retirement sections and
the S-9e1 ledger sections in order. The merged tree was gated on disposable
PG15 + Redis7: fmt, clippy and `cargo check --workspace --all-targets` 0;
`cms-db` 76 targets / 488 passed / 0 failed / 2 ignored; workspace 230
targets / 1,515 passed / 0 failed / 2 ignored; parity twice 37/37 steps and
366 leaves at `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e`;
panel 3 files / 24 tests and tsc 5.9.3 0; `__gates.sh` nine gates 0, config
53/0, expose 30/0 + render expose 11/0, agent protocol and syntax 0.

The parent's distinct control bound `ended_by` to NULL in `end_block`; the
admin-attribution test failed at `security_block_query_live.rs:189` with
`left: None, right: Some(42)`, exit 101. `write.rs` was restored
byte-identically at SHA256
`a88e06f1e8e93692ca954e979f19fc287803e31f201e6d0cb2ce8da8648165f7`;
the targeted test and full `cms-db` were green after.

The lane landed as `96e46b5b0dd5585e326fd566bfcdcc98ee199fcc` (no-ff; parents
`61015f79` and `5c9812c0`). The landing checkout's untracked `.worktrees/`
was left untouched. S9e1 is closed; the next slice starts from the landed
tree.
