# Perspective registry — append-only

Every perspective this migration must keep in view. **Entries are added, never deleted, never
merged away.** Retiring a perspective is a recorded decision (`## Retired`, with the reason and the
slice that made it obsolete), never an edit that removes the row.

A slice's coverage table enumerates the rows whose domain it touches, each as
`proved — <command> → <output>` or `n/a — <one clause>`. An absent row is `unowned` and blocks the
merge. The cell-state rule resolves to `dev/agent-protocol.md` §1 (Evidence: a gate counts only
once it has been seen to fail on a dead input); claim and overlap rules resolve to
`coordination/PROTOCOL.md`. This file carries the list; no workflow document is duplicated here.

## A. Equivalence (did it move without changing?)

| ID | Perspective | Domain | Proof |
|---|---|---|---|
| P-01 | route table identity: every route exists, same method, same path | D02 | generated list diff; `FEATURES.tsv` is an unimplemented S-1 follow-up contract, not a current gate (`dev/migration/PLAN.md` §4.1) |
| P-02 | status codes and redirect targets, including the error page | D02 | differential replay |
| P-03 | HTML byte identity for the same template and data | D03 | byte compare, whitespace-normalised only where recorded |
| P-04 | template variable completeness: no undefined variable renders | D03 | Strict; a fixture with a missing key must fail |
| P-05 | i18n: TH and EN dictionaries produce the same keys and the same fallbacks | D03/D11 | dictionary key diff |
| P-06 | RPC method identity: name, argument names, reply shape | D01 | RPC replay per method |
| P-07 | wire framing, one message per CRLF line, 1 MiB cap both directions | D01 | oversized-message test |
| P-08 | ordering and pagination of every list surface | D02 | fixture with ties at the page boundary |
| P-09 | clock and timezone: intervals, deadlines, contest start/end, `parseInterval` semantics | D04 | fixtures around DST and midnight |
| P-10 | numeric semantics: score arithmetic, rounding, ties, `float` vs decimal | D08 | scoring-oracle comparison |
| P-11 | idempotency: the same submission replayed twice | D09 | duplicate delivery test |
| P-12 | bulk and batch operations produce the same rows as the single-row path | D02 | matrix over n=1 and n=many |
| P-13 | empty states: zero rows, zero contests, a contest with no tasks, a task with no active dataset | D02/D08 | the 2026-10-15 case as a fixture |
| P-14 | unicode, RTL and long strings in every rendered field | D03 | fixture corpus |

## B. Security (what must not open)

| ID | Perspective | Domain | Proof |
|---|---|---|---|
| P-15 | authz on every route: allowed/denied matrix per permission key | D06 | matrix test, deny-by-default |
| P-16 | `all:all` expands identically everywhere; one expansion rule | D06 | parity test against the Python predicate |
| P-17 | field-level permission rules exist once, not three times | D06 | single definition + test |
| P-18 | session: cookie flags, expiry, rotation, fixation, CSRF on every mutating route | D05 | attack test per property |
| P-19 | password formats: `bcrypt:` and `plaintext:` prefixes, timing-safe compare, no silent truncation | D05 | fixture per format |
| P-20 | lockout, rate limit and CAPTCHA parity, including the exemptions | D05 | threshold test per path |
| P-21 | SQL injection: no interpolated value reaches the database | D04 | grep gate + deliberate-injection test |
| P-22 | template injection: no user-controlled template source | D03 | review + test with `{{...}}` in data |
| P-23 | XSS: autoescape on for every rendered template, including fragments and macros | D03 | payload corpus |
| P-24 | path traversal on `/file/:digest/:name`, statements, attachments, testcase download | D10 | `../` corpus |
| P-25 | SSRF: any server-side fetch of a user-supplied URL | D02 | internal-address corpus |
| P-26 | archive extraction (dump import, backup restore): zip/tar slip, symlink escape, size bomb | D10/D12 | malicious archive fixtures |
| P-27 | Docker socket: nothing outside one audited boundary can reach it; never root-equivalent from the panel | D12 | capability test + review |
| P-28 | secrets: never in logs, never in the browser, never in an error body | D01/D12 | log and bundle grep |
| P-29 | RPC authentication fails closed when the secret is unset, and the secret never appears in a message | D01 | unset-secret test |
| P-30 | submission flood: per-participant and per-contest limits applied before enqueue | D09 | load test with a bounded queue |
| P-31 | sandbox: untrusted code runs only in the isolating sandbox; no configuration can select the other | D08 | selection test |
| P-32 | audit: append-only, written before the change commits, no unaudited mutation path | D07 | policy test + code path inventory |
| P-33 | RLS: enabled and forced on every table, the app role is demoted, the actor is set per transaction | D04 | coverage gate + role attributes |
| P-34 | resource limits: request body caps, upload caps, output caps, timeouts on every outbound call | D02/D12 | boundary test per limit |
| P-35 | dependency supply chain: licences, advisories, pinned versions, reproducible lockfile | D12 | `deny.toml` + CI |

## C. Operations (what happens at 03:00 during a contest)

| ID | Perspective | Domain | Proof |
|---|---|---|---|
| P-36 | zero-downtime cutover: the new process starts beside the old, the proxy switches, no restart of a running stack | D12 | rehearsal on the dev stack |
| P-37 | rollback: switching the proxy back is sufficient, and the data written by the new process is readable by the old | D12 | rollback drill, recorded |
| P-38 | observability: logs, metrics and traces exist for every new process and name the same things | D12 | endpoint read after deploy |
| P-39 | config compatibility: every TOML section and key keeps its meaning and default | D11 | config fixture + a rendered config diff |
| P-40 | backup/restore and large-object layout stay readable by both stacks during the transition | D10/D12 | restore drill |
| P-41 | CLI surface: same command names, arguments, exit codes and messages | D12 | command table test |
| P-42 | queue and cache semantics: Redis keys, TTLs, and what happens when Redis is down | D09 | failure injection |

### S-6d4 — the evaluation daemon (2026-11-27)

| Perspective | Status | Evidence |
|---|---|---|
| P-36 cutover | **partly proved** — the compose service now runs `cms-evaluation` on the same port with the same published bind, but no rehearsal on the dev stack has been run, so the zero-downtime claim is not yet earned | `docker-compose.yml` service block; `cms-evaluation --help` path unexercised |
| P-37 rollback | proved at source level — reverting `8cf56448` restores `cmsEvaluationService` and the Python unit is one commit back (`35083c54`), so the switch is one revert each way; no data shape changed | `git revert` of the two, no migration involved |
| P-38 observability | partly proved — the daemon logs a named line per failed sweep and per failed operation, and `queue_status` reports depth; no metrics endpoint exists | `cms-evaluation/src/run.rs:66-68`, `service.rs` `queue_status` |
| P-41 CLI surface | proved — `cms-evaluation` reads the same `EVALUATION_SERVICE_PORT`/`SHARD` names, binds the configured port (`0.0.0.0:25000`), refuses a missing or empty `DATABASE_URL` with a named message and exit 1, and the healthcheck names the binary it starts | `env -u DATABASE_URL` and `DATABASE_URL=""` both → `real_exit=1` plus the refusal line; with a scratch URL it prints `listening on 0.0.0.0:25000`; `docker compose config` parses the block |
| P-43 no duplicate implementation | proved — `EvaluationService.py` (1,178), `workerpool.py` (497) and the entrypoint (53) are deleted in the same epic, and the retry limits are re-pointed at their existing home rather than copied | `35083c54` |
| P-44 one concept, one definition | proved — the reply deadline exists once in `cms-svc` `READ_TIMEOUT` and the worker pool's separate supervision was not reproduced beside it | `2d35d56f` |
| P-45 complexity budget | proved — longest function 38 lines, largest touched file under 250 code lines, four `#[allow(dead_code)]` documented as the shared-fixture case | measured over `git diff --name-only` |
| P-48 record | proved — this section, `dev/migration/PLAN.md` S-6d4, and the epic T6/T7 rows carry the SHAs and the measured numbers | this file, `PLAN.md`, `epics/017` |

Two behaviours deliberately still owned by Python, and the reason each is not a duplicate: the
`ServiceCoord` dial from `PrometheusExporter`/`contest`/`admin`/`AddSubmission` is a *client* of the
service, which the Rust binary now answers on 25000 — not an implementation of it; and
`src/cms/service/esoperations.py` still owns the planner, which decides what work exists rather than
performing it. The daemon consumes that contract instead of restating it.

## D. Quality and process

| ID | Perspective | Domain | Proof |
|---|---|---|---|
| P-43 | no duplicate implementation: the Python unit is deleted in the slice that replaces it | all | delete-auditor seat |
| P-44 | one concept, one definition: a second copy of a rule, route or type is refused at plan time | all | concept registry |
| P-45 | complexity budget: no function over ~40 lines, no file over ~250 lines, no layer violation | all | lint + review |
| P-46 | performance: a measured number and the command that produced it, per surface that can regress | D02/D04 | benchmark, recorded |
| P-47 | accessibility and keyboard paths on every rendered surface that a human uses | D03 | browser seat |
| P-48 | record: decision, rejected alternative, evidence line, written when it happened | all | epic file row |

### S-6e0 — the ranking-projection prerequisite (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — BTreeMap keys and sorted scopes; `rows_are_produced_in_a_stable_order` and the multi-owner prune case pass; live writes of `b`, `a` reach both rows | `ranking_projection.rs`, `ranking_projection_sql.rs`, `ranking_projection_live.rs` |
| P-11 idempotency | proved — a repeated hidden push conflicts on `(key, contest_id)` and refreshes `updated_at` from a backdated row without inserting a second row | `a_conflict_updates_the_row_and_refreshes_updated_at` |
| P-12 bulk and batch | proved — all seven batches commit in one transaction; a missing `l_name` in the second batch leaves the first batch's contest row absent | `all_seven_upserts_execute_against_the_production_shaped_tables`, `an_invalid_later_batch_rolls_back_the_earlier_batches` |
| P-13 empty states | proved — a hidden batch with no payloads and an explicit owner reclaims that owner's tombstones while contest 8 survives | `an_empty_scoped_push_prunes_the_named_owner` |
| P-21 SQL injection | proved — every statement is a static `&'static str` and every value is a bound parameter; no payload text reaches SQL | `src/ranking_projection/statement.rs`, `writer.rs::bind_value` |
| P-28 secrets | proved — `require_scratch_url` parses only `CMS_DB_TEST_URL` with `PgConnectOptions` before any connection, accepts a database name containing `test` (the `tests/schema_live.rs:27` convention) and refuses any other name; host and port are free, `DATABASE_URL` is never read, and no credential is in the repo | absent, empty and `DATABASE_URL`-only → 6 failed rc 101 with `CMS_DB_TEST_URL must name a scratch database with "test" in its name; DATABASE_URL is never a fallback`; `cmsdb_evaluate` → 6 failed rc 101 with the same line plus `database "cmsdb_evaluate" is not scratch`; three classifier tests passed in all four runs |
| P-33 RLS | n/a — the fixture creates seven `TEMP` tables in a scratch database; no production schema, role or policy is touched | `tests/support/ranking_projection.rs` |
| P-35 dependencies | proved — no manifest edge added; jsonb uses the existing `sqlx` `json` feature via `JsonValue`/`Json` | `backend/Cargo.toml` sqlx features; `git diff` shows no Cargo change |
| P-43 no duplicate implementation | n/a — this slice is a library prerequisite; the Python module and `write_projection` remain the live implementation until the daemon slice replaces them | slice scope ends before daemon, RPC, HTTP or deletion |
| P-44 one concept, one definition | proved — one `SPECS` table owns columns, required fields, scope and conflict target, and one statement per resource owns its SQL | `src/ranking_projection/mod.rs`, `statement.rs` |
| P-45 complexity budget | proved — largest touched file 237 code lines, longest function 35 lines, no added lint suppression | measured over every file in the diff |
| P-48 record | proved — the corrected base, gate counts, mutation text, restore hash, URL-classifier rule and remaining limitation are written to `BOARD.md` S6e0 and `PLAN.md` S-6e0 | those two files |

### S-6e1 — the proxy identifier primitive (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-14 unicode | proved — every non-ASCII scalar becomes `_` plus lowercase unpadded hex; `é`, `ก`, `😀`, `٣`, `Ａ` and `中` are encoded, never passed through, and the docstring's `A-Za-z0-9_.` claim is contradicted by `_5f` and `_2e` in the pinned outputs | `tests/ranking_projection_identifier.rs`, `pinned_examples_match_the_python_source`, `non_ascii_alphanumerics_are_encoded_not_passed_through` |
| P-11 idempotency | proved — the same input always encodes the same key, and 36 encoded-looking and Unicode inputs produce 36 distinct outputs | `distinct_inputs_have_distinct_encodings`, rc 0 with 4 target tests passed |
| P-35 dependencies | proved — `std::fmt::Write` is in the standard library; `git diff` shows no manifest edge | `backend/cms-db/Cargo.toml` unchanged |
| P-43 no duplicate implementation | n/a — a pure library primitive for a future snapshot reader; `ProxyService.encode_id` stays live because the slice stops before the daemon and Python deletion | scope recorded in `BOARD.md` S6e1 |
| P-44 one concept, one definition | proved — one function owns the ASCII-versus-Unicode decision; the tests read the Python source's recorded outputs rather than restating the algorithm | `src/ranking_projection/identifier.rs`, test module documentation |
| P-45 complexity budget | proved — largest touched Rust file 101 code lines, longest function 14 lines, one-line inline comment maximum, no added lint suppression; fmt and clippy rc 0 | measured over every file in the diff |
| P-48 record | proved — corrected base `f8a67aa0`, both mutation failures with rc 101, byte-identical restore hash, gate counts and the dash-example correction are in `BOARD.md` S6e1 and `PLAN.md` S-6e1 | those two files |

The oracle conflict is recorded rather than hidden: the brief's `a_b.c-d e -> a_5fb_2ec_2d_20e`
drops the literal `d` that survives `-`'s `_2d`; the executed Python source prints
`a_5fb_2ec_2dd_20e`, and the implementation treats the source as the specification.

### S-6e2 — the proxy contest snapshot (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — all five maps are `BTreeMap`s; the contest-task read orders by `num NULLS LAST, t.id` so `task_problems` is stable, and the whole snapshot equals one explicit oracle | `every_payload_map_and_task_problem_matches_the_oracle`, 6/0 twice |
| P-11 idempotency | proved — the fixture's `TEMP` tables seed the same contest on every run; two consecutive live runs against one server each pass 6/0 | `gate-live-1.log`, `gate-live-2.log` |
| P-14 unicode | proved — punctuation in `proxy-snapshot_2026` encodes to `proxy_2dsnapshot_5f2026`, and the alias never changes the real-username key | live oracle's `contest_key` and `alias_5fuser` |
| P-21 SQL injection | proved — every statement is a static string with a bound contest id; no name from a row is interpolated | `snapshot/rows.rs` |
| P-28 secrets | proved — only `CMS_DB_TEST_URL` is read, parsed with `PgConnectOptions` before connecting, and its database name must contain `test`; missing, empty, `DATABASE_URL`-only and `cmsdb_evaluate` URLs each fail rc 101 with the named precondition | 3 negative runs, 4 passed / 2 failed each |
| P-33 RLS | n/a — the fixture creates connection-local `TEMP` tables; no production schema, role or policy is touched | `tests/snapshot_live/fixture.rs` |
| P-35 dependencies | proved — `cms-proxy` adds only workspace crates; the only new manifest edge is the crate itself plus tokio as a dev-dependency for `#[tokio::test]` | `backend/Cargo.toml`, `cms-proxy/Cargo.toml` |
| P-43 no duplicate implementation | n/a — the Python `initialize` stays live until the daemon slice; this crate calls the existing `cms-db` username helpers and `cms-grading` score types rather than copying their rules | scope in `BOARD.md` S6e2 |
| P-44 one concept, one definition | proved — one `encode_ranking_id` call produces both the user's team key and the team map key; name policy lives in `resolve_config`, score maxima in `ScoreType` | `display_names`, `score_type_of` |
| P-45 complexity budget | proved — largest touched file 200 code lines, longest function at most 40 code lines, no inline comment blocks, no added lint suppression; fmt and clippy rc 0 | measured over every touched Rust file |
| P-48 record | proved — corrected base `ea882074`, gate counts, the alias-policy mutation and its byte-identical restore hash, and the URL refusals are in `BOARD.md` S6e2 and `PLAN.md` S-6e2 | those two files |

The oracle conflict is recorded rather than hidden: the brief's base `10cf3d0f` predates the
board-claim commit, while the lane's actual cut is `ea882074`.

### S-6e3 — the proxy submission payloads (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — both payload maps are `BTreeMap`s; the score subchange key uses submission time and suffix `s`, the token key uses token time and suffix `t`, and the full maps equal the oracle | `a_fully_scored_submission_matches_the_python_oracle`, `a_token_subchange_uses_the_token_time_and_encoded_keys`, 13/0 twice |
| P-11 idempotency | proved — the fixture's `TEMP` tables seed the same five submissions on every connection; two consecutive live runs against one server each pass 13/0 | gate-live1 and gate-live2 |
| P-14 unicode | proved — `alias.user` encodes to `alias_2euser`, `hidden.user` to `hidden_2euser` and `token_user` to `token_5fuser`, while the projection keeps the real username | live oracle and `every_projection_field_matches_the_joined_rows` |
| P-21 SQL injection | proved — one static statement with a bound submission id; no row-derived name is interpolated | `submission/rows.rs` |
| P-28 secrets | proved — only `CMS_DB_TEST_URL` is parsed with `PgConnectOptions` and its name must contain `test`; missing, empty, `DATABASE_URL`-only, production-name and malformed URLs each fail rc 101 by name before connecting | 4 negative live runs plus 5 fixture unit tests |
| P-33 RLS | n/a — the fixture creates connection-local `TEMP` tables; no production schema, role or policy is touched | `tests/submission_projection_live/fixture.rs` |
| P-35 dependencies | proved — no manifest change; the reader uses the `cms-db`, `sqlx`, `serde_json` and `thiserror` edges already in `cms-proxy/Cargo.toml` | gate clippy and the staged path list |
| P-43 no duplicate implementation | proved — `encode_ranking_id` comes from `cms-db`; the scored rule is decided once in `is_scored`, and SQL projects only the two detail-presence flags it needs | `submission/mod.rs`, `submission/payload.rs` |
| P-44 one concept, one definition | proved — the submission map builder is shared by both notifications, and the five-field scored rule lives in one function rather than in the SQL and Rust layers both | `submission_map` and `is_scored` |
| P-45 complexity budget | proved — largest touched file 183 code lines, longest function 25, no inline comment blocks, no added lint suppression, original crate docs preserved verbatim | measured over every touched Rust file |
| P-48 record | proved — corrected base `57e46037`, the suffix mutation and its byte-identical restore hash, four URL refusals and all gate counts are in `BOARD.md` S6e3 and `PLAN.md` S-6e3 | those two files |

The oracle conflict is recorded rather than hidden: the board claim's `34b65573` predates the
claim commit, while the lane's actual cut is `57e46037`.

### S-6e4 — the proxy service core and RPC table (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — the five snapshot batches are Contests, Teams, Users, Hidden, Tasks, and the two notification batches are Submissions then Subchanges; the dataset refresh writes five snapshot batches and exactly one combined pair | `reinitialize_writes_five_batches_in_python_order`, `dataset_update_reinitializes_then_writes_one_combined_transaction`, 21/0 |
| P-11 idempotency | proved — duplicate direct score calls write again and leave one id in the set; the live targets use connection-local `TEMP` tables and pass 13/0 twice on one server | `a_valid_score_writes_the_exact_maps_and_records_the_id`, gate-sub1 and gate-sub2 |
| P-21 SQL injection | proved — the task membership read binds both ids, the shared submission SELECT and FROM are built once, and no caller text enters SQL | `membership_is_read_with_bound_ids_and_no_interpolated_name`, `both_reads_share_the_columns_and_joins` |
| P-28 secrets | proved — only a scratch-named URL builds the lazy pool; a production name, malformed URL and a URL carrying `secret` are refused without echoing it, and no `Debug` implementation prints the pool | three constructor unit tests in `service/database/backend.rs` |
| P-33 RLS | n/a — the service writes through the existing `cms-db` writer and the live fixtures use `TEMP` tables; no production schema, role or policy is touched | `tests/proxy_service/fake.rs`, unchanged live fixtures |
| P-35 dependencies | proved — `tokio` moved from dev to normal dependencies and `cms-proto`/`cms-svc` path edges were added; no external crate or new service appeared | `backend/cms-proxy/Cargo.toml`, clippy rc 0 |
| P-43 no duplicate implementation | proved — snapshot and notification payloads come from `cms-proxy` readers and `cms-db::write_projection` owns SQL and transactions; the service only decides order, scopes and skip rules | `service/core.rs`, `service/database/backend.rs` |
| P-44 one concept, one definition | proved — the contest comes from `cms_db::contest_binding` per pass, not a frozen field; the sent sets are owned by one mutex state and record ids only after a successful write | `service/backend.rs:contest_binding`, `service/core.rs` |
| P-45 complexity budget | proved — largest touched file 186 code lines, longest function 40, longest inline comment block 1, no added lint suppression, removed docs all restored | measured over every touched Rust file |
| P-48 record | proved — corrected base `ab611c81`, all gate counts, the hidden-scope mutation with rc 101 and its byte-identical restore hash, and the deferred-sweeper decision are in `BOARD.md` S6e4 and `PLAN.md` S-6e4 | those two files |

The decision records that `search_operations_not_done` is deferred to S6e5 with the
sweeper; the S6e4 method table deliberately carries only echo, quit and the four
direct `ProxyService` methods.

Follow-up on `ba3116f9` confirms P-28 as test-only: production accepts every valid
PostgreSQL URL, the one scratch guard runs once in `scratch_guard.rs`, and live
targets now cover both service task reads (7/0 twice) plus the unchanged snapshot
and submission payload targets. P-08 also covers Python's read order when a
submission is missing.

### S-6e5 — the proxy sweeper and host (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — the pass reads task snapshot before contest submissions, reinitializes before recovery, and writes one Submissions then Subchanges transaction; the daemon announces five batches before its first RPC answer | `a_changed_task_map_is_reannounced_before_recovery`, `a_host_initializes_answers_recovers_and_stops_with_its_sweeper`, 18/0 + 1/0 |
| P-11 idempotency | proved — a second sweep with unchanged task map and sent sets writes nothing; live fixtures use connection-local `TEMP` tables and pass 4/0 and 10/0 twice | `a_second_sweep_with_unchanged_state_writes_nothing`, gate-live runs |
| P-14 unicode | proved — live task and contest-submission reads keep the encoded contest key `proxy_2dsnapshot_5f2026` and the encoded real usernames while the projection keeps the real names | `a_task_snapshot_matches_the_literal_task_oracle`, `contest_rows_are_filtered_by_participation_and_ordered_by_id` |
| P-21 SQL injection | proved — the contest submission statement shares one static SELECT/FROM with the by-id and by-task reads and binds only `$1`; the task snapshot reuses `CONTEST_BY_ID` and `CONTEST_TASKS` | `the_contest_read_filters_the_participation_and_orders_by_id` |
| P-28 secrets | proved — production accepts `cmsdb_evaluate` and every valid URL; `DATABASE_URL`, `PROXY_SERVICE_PORT`, `PROXY_SERVICE_SHARD` are parsed by variable name without a connection, `RPC_SECRET` is optional, and no error carries a URL or secret | 5 binary-settings tests, 2 backend constructor tests, `DaemonError` strings |
| P-33 RLS | n/a — the fake backend records batches in memory and live fixtures use `TEMP` tables; the production writer is the unchanged `cms_db::write_projection` | `tests/proxy_sweeper/fake.rs`, unchanged fixtures |
| P-35 dependencies | proved — no new crate; the `[[bin]]` entry and sweeper use existing `cms-db`, `cms-proto`, `cms-svc`, `sqlx`, `serde_json`, `tokio` and `thiserror` edges | `cms-proxy/Cargo.toml`, clippy rc 0 |
| P-43 no duplicate implementation | proved — both snapshot readers share `read_contest_basis`/`read_tasks`, all three submission reads share `SUBMISSION_SELECT`/`SUBMISSION_FROM`, and recovery calls the same payload builders as the direct RPCs | `snapshot/mod.rs`, `submission/{mod,rows}.rs`, `service/sweep.rs` |
| P-44 one concept, one definition | proved — one `ServiceState` mutex owns pushed tasks and both sent sets behind `Arc`, and one `write_combined` performs every notification and recovery write | `service/core.rs`, `service/sweep.rs` |
| P-45 complexity budget | proved — largest touched file 234 code lines, longest function 35, longest inline comment block 1, no added lint suppression or placeholder | measured over all 27 touched Rust files |
| P-48 record | proved — corrected base `045077ee`, all gate counts, the official-filter mutation with rc 101 and its byte-identical sha256 restore, and the one-file test-scope deviation are in `BOARD.md` S6e5 and `PLAN.md` S-6e5 | those two files |

The scope deviation is recorded rather than hidden: `tests/proxy_service/methods.rs`
was outside the dispatch's file list, but its S6e4 assertion that
`search_operations_not_done` is absent directly contradicted the required
seven-method table, so the literal and that one assertion were updated and the
rest of the file left byte-identical.

### S-6e6: the repository proxy cutover (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved: initialization and five snapshot batches precede the sweep; the oracle combines seven batches in ProxyExecutor's resource order and the Rust daemon announces before serving | `proxy_daemon.rs`, `proxy_projection.py::oracle`, two harness runs |
| P-11 idempotency | proved: each harness run creates a fresh uniquely named database and drops it on exit; two consecutive runs against the same scratch server produced the same counts and hash | gate logs, cleanup path |
| P-14 unicode | proved: encoded keys for punctuation come from the one `encode_ranking_id` primitive in both paths; the oracle calls the shipped payload methods rather than recoding them | `ProxyService.py`, `backend/cms-db/src/ranking_projection/identifier.rs` |
| P-21 SQL injection | proved: the oracle's schema load and TRUNCATE use bound identifiers, and the harness never interpolates row data into SQL | `proxy_projection.py::scratch_database`, `clear`, `dump` |
| P-28 secrets | proved: the harness reads only `CMS_DB_TEST_URL`, refuses a name without `test`, sends a test-only RPC secret to a child with an explicit environment, and never falls back to `DATABASE_URL` | `read_base_url`, `Daemon.environment`, two runs |
| P-33 RLS | n/a: the oracle's scratch database applies the ranking-table creation migration without production roles or policies; no production schema is touched | `proxy_projection.sql`, frozen schema load |
| P-35 dependencies | proved: no manifest or lockfile change; the oracle uses psycopg2 already installed in the core image, and pgrep is already used by other Rust services | staged path list, compose healthcheck gates |
| P-43 no duplicate implementation | proved: the oracle calls current `ProxyService` methods and `write_projection`, reads the seven names from `ranking_projection.TABLES`, and applies the panel's own migration for DDL | `proxy_projection.py`, `proxy_seed.py`, `proxy_projection.sql` |
| P-44 one concept, one definition | proved: compose, config template, update engine and the gate each name `PROXY_SERVICE_PORT` and `PROXY_SERVICE_ADDR` once; the pgrep check matches the other Rust services | wiring assertions in `tests/test_proxy_cutover.sh` |
| P-45 complexity budget | proved: largest new Python file 235 code lines, longest function 34; no lint suppression or placeholder | measured over every new file |
| P-48 record | proved: the corrected base, gate counts, mismatch and byte-identical restore are in `BOARD.md` S6e6 and `PLAN.md` S-6e6 | those two files |

The record is corrected rather than hidden: the board row named the
pre-claim landing HEAD `91091119` while the actual board claim and lane base
are `94baf4e3`.

### S-9e0 — the shared login-security crate (2026-11-28)

| Perspective | Status | Evidence |
|---|---|---|
| P-20 lockout/CAPTCHA parity | proved — final 115-step replay, 1137 compared leaves, both sha256 `89ba4db72fed9bc3fd425dce51b17bb28b92a05d808d6da0f4effd860b9f85e9`, two harness invocations with two replays each; local insertion order and eviction tie-break pinned by `tests/local_order.rs` against Python 3.12.3, including `z-first` evicted before `a-second` | `scripts/parity/login_security.py`, `tests/test_login_security_parity.sh`, `tests/local_order.rs` |
| P-42 queue/cache semantics | proved — atomic INCR/EXPIRE, SETEX, SCAN, DEL of counters plus lists, deterministic pure TTL helper for ttl 0 and negative TTL, no-expiry and positive-TTL live checks, degraded fallback; live target 8/0 twice; local buckets carry a checked insertion sequence matching Python dict order, allocation happens before any map mutation, `clear()` resets the sequence, and sentinel-free `total_cmp` eviction handles infinite remaining TTL | `tests/redis_live.rs`, `tests/local_order.rs`, `tests/local_storage.rs`, `storage/redis.rs`, `storage/local.rs` |
| P-35 dependency supply chain | proved — exact redis 0.32.7, seven added crates and licences recorded with `cargo info` | `dev/migration/PLAN.md` S-9e0 |
| P-28 secrets | proved — test URL parser rejects credentials and non-loopback hosts; errors never echo a URL | `disposable_redis_config`, replay stderr |
| P-45 complexity budget | proved — final measured maxima 237 code lines and 37-line longest function over 20 files, including `storage/local.rs` 237/32 and `tests/local_order.rs` 129/33; no multi-line inline comment blocks, one retained shell WHY line, zero suppressions | explicit command in `PLAN.md` S-9e0 final section |
| P-48 record | proved — board S9e0 is done at local merge `a962f52c` (lane `358951ca`, base `0f5fd4dd`, not pushed); first-commit base omission is preserved in the merge body; selection rules and parent negative control are written down | `coordination/BOARD.md`, `PLAN.md` S-9e0 |

Follow-up on `ddc88e3e` corrected the hand-written parser, but its Python 3.14
corpus and mapped-case shim were themselves superseded. The parent ran the
corpus inside `cms-parity:local`: Python 3.12.3 is the production runtime and
its real `cms.server.login_counters.is_loopback` is authoritative. The host
3.14 corpus was supplied by mistake, not by the operator; the two runtimes
disagree only on IPv4-mapped loopback, and the final Rust behavior follows 3.12
with mapped loopback false. The shim was removed; the 43-value production
corpus, new hash `89ba4db72fed9bc3fd425dce51b17bb28b92a05d808d6da0f4effd860b9f85e9`
(115 steps / 1137 leaves), `BackendSelection` and overflow proof are recorded
in `PLAN.md` S-9e0. The mapped-true control now fails the real oracle with
`python=False rust=True` and restored to sha256
`478ccdb920e01d99de16c0dff09ee4674582f3f1a69c7462f33140da49656048`; the
earlier false-mutation control tested the shim and remains in history as
superseded.

### S-9e1 — cms-db security-block ledger (2026-11-29)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — close-then-insert runs in one transaction, `ended_at` equals the new `started_at`, one-statement `end_block`, and `started_at DESC, id DESC` ordering | `a_duplicate_closes_the_previous_null_identity_row`, `a_failed_insert_rolls_back_the_close_step`, `equal_timestamps_are_ordered_by_descending_id`, 14/0 new tests |
| P-11 idempotency | proved — each repeat creates fresh uniquely named databases from both real migrations and drops them; two gate runs produced the same 37-step hash | gate logs, `LedgerDb` cleanup thread |
| P-14 unicode | n/a — no localized text in the ledger scenario; JSON detail keeps nested, scalar, array and null values byte-exact through both runtimes | `json_detail_round_trips_nested_object_array_scalar_and_null`, parity step 1 |
| P-20 login parity | proved — panel `block-ledger.ts` runs unmodified over a real unscoped Prisma client; 37/37 steps and 366 leaves match on two runs at sha256 `7ac9d152cef818a24a0a2ad4b84ea1812fe5b2d8043224c9f585ae6b9073287e` | `scripts/parity/login_ledger.py`, `tests/test_login_ledger_parity.sh` |
| P-21 SQL injection | proved — all eight ledger functions use static statements with bound values; the two scenario `raw` steps use fixed literals owned by the scenario and are never built from user text | `security_block.rs` constants, `replay/steps.rs`, scenario file |
| P-28 secrets | proved — the report requires explicit loopback URLs with `test` in the DB name, passes no `DATABASE_URL`, and prints only counts and hashes; disposable credentials never appear in output | `login_ledger.py::read_url`, two green gate runs |
| P-33 RLS | n/a — no production schema, role or policy is touched; the oracle substitutes the actor-aware wrapper with an unscoped client inside a disposable database | `login_ledger.ts::substitutePrisma`, PRIS perspectives in PLAN |
| P-35 dependencies | proved — no new package or version; `serde_json` was already in the workspace lock and only the `cms-db` dependency edge was added | `backend/Cargo.lock` one-line diff |
| P-42 queue/cache semantics | n/a — no queue; expiry boundary and wildcard exclusion are pinned by live tests and by the parity nonmatch step | `expiry_closes_past_and_equal_but_not_future_or_null`, `wildcard_exemptions_match_only_one_blank_dimension` |
| P-43 no duplicate implementation | proved — the oracle calls the panel functions, the replay calls the eight public cms-db functions, and both use the existing canonical helpers; no ledger SQL is copied | `login_ledger.ts`, `replay/{mod,steps}.rs`, `login_ledger.py` |
| P-44 one concept, one definition | proved — one `SECURITY_BLOCK` declaration, one typed row decoder, one close statement shared by record and end-active, and one report comparator | `security_block.rs`, `lib.rs`, `login_ledger.py` |
| P-45 complexity budget | proved — maximum 247 code lines and a 38-line longest function over every touched file; no multi-line inline comments, suppressions or placeholders | measurement command and counts in `PLAN.md` S-9e1 |
| P-48 record | proved — board S9e1 names the exact scope, base and actual lane path; PLAN records source disagreement, adjudication, both scope deviations, gate counts, hashes and the two negative controls | `coordination/BOARD.md`, `dev/migration/PLAN.md` S-9e1 |

### S-9e1 hardening follow-up (2026-11-29)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — one `CLOSE_IDENTITY` statement closes old rows in `record_block` and exact identities in `end_active_blocks`; two raw-seeded active rows with one identity both close with count 2 | `sql.rs`, `write.rs`, `end_active_closes_every_matching_active_row`, 21/0 new tests |
| P-11 idempotency | proved — cleanup guard is built immediately after `CREATE DATABASE`, before connection and migrations; a guard failure panics with the safe database name only | `support/security_block.rs::Cleanup::run_sync`, `cleanup_failure_names_only_the_database` |
| P-14 unicode | n/a — no localized text is introduced; JSON null and omitted detail are distinguished by live assertions | `json_detail_round_trips_nested_object_array_scalar_and_null` |
| P-20 login parity | proved — real panel types (`BlockEventInput`, `typeof import`) and unmodified ledger; 37/37 steps, 366 leaves at sha256 `7ac9d152…` twice | `login_ledger.ts`, parity gate log |
| P-21 SQL injection | proved — static bound statements only; the scenario's raw rows are fixed literals; `adminId` uses `i32::try_from` and is required | `sql.rs`, `replay/steps.rs` |
| P-28 secrets | proved — URL/password redacted from child stderr, fake-password probe leaked neither; replay `Connect` hides the URL while keeping the sqlx source | `login_ledger.py::sanitize`, `ReplayError`, probe output |
| P-33 RLS | n/a — only the substituted unscoped oracle client touches a disposable DB; no production role or policy changed | PLAN hardening section |
| P-35 dependencies | proved — no manifest or lockfile change in the hardening commit; pinned local vitest 4.1.12 / tsc 5.9.3 used, bunx versions discarded | `node_modules/*/package.json`, gate log |
| P-42 cache semantics | n/a — no queue; boundary rules are pinned by expiry and wildcard tests plus the parity nonmatch step | `expiry_closes_past_and_equal_but_not_future_or_null`, `wildcard_exemptions_match_only_one_blank_dimension` |
| P-43 no duplicate implementation | proved — one module owns model/SQL/write/read, one report comparator, one column-list macro and one identity-close statement | `security_block/{mod,model,sql,write,read}.rs`, `login_ledger.py` |
| P-44 one concept, one definition | proved — `SecurityBlock::identity()` removed in favour of typed `BlockIdentity`; crate-root re-exports unchanged | `lib.rs`, `security_block/model.rs` |
| P-45 complexity budget | proved — maxima 187 code lines and 38-line function over every touched file; no suppressions or placeholders | measurement command in `PLAN.md` S-9e1 hardening |
| P-48 record | proved — BOARD S9e1 canonical path and `verify` status, PLAN corrections (including the 74-character base line in `fa226b1c`) and counts recorded | `coordination/BOARD.md`, `dev/migration/PLAN.md` |

### S-9e1 final correction (2026-11-29)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — `CLOSE_RECORD` deactivates old rows without touching `ended_by`, while `CLOSE_IDENTITY` records the admin for `endActiveBlocks`; the preserved-value live test proves `ended_by = Some(9)` survives a duplicate record | `sql.rs`, `write.rs`, `record_preserves_ended_by_on_a_raw_active_row` |
| P-11 idempotency | proved — one cleanup failure test remains in the live target; the guard is built immediately after `CREATE DATABASE` and panics with the safe name only | `security_block_live.rs`, `support/security_block.rs::Cleanup` |
| P-14 unicode | n/a — no localized text introduced; scenario unchanged at 37 steps / 366 leaves | parity report log |
| P-20 login parity | proved — fail-closed TypeScript fields and typed Rust error sources still produce the same 37-step document twice at sha256 `7ac9d152…` | `login_ledger.ts`, `login_ledger.py`, `replay/mod.rs` |
| P-21 SQL injection | proved — all statements are static and bound; one predicate macro and one column macro are the only shared SQL fragments; raw literals are fixed scenario data | `sql.rs`, `replay/steps.rs` |
| P-28 secrets | proved — Python/TS/Rust guards reject query and fragment, accept bracketed IPv6 loopback, require `test` in the DB name and never fall back to `DATABASE_URL`; CLI prints source chain without URLs | guard unit tests, Python probe, CLI probe |
| P-33 RLS | n/a — only a disposable DB and the substituted unscoped oracle client are touched; no production role, schema or policy changed | PLAN final section |
| P-35 dependencies | proved — no manifest or lock change; local pinned vitest 4.1.12 / tsc 5.9.3 used with a temporary ignored symlink removed afterwards | panel gate logs |
| P-42 cache semantics | n/a — no queue; wildcard, expiry and count boundaries remain pinned by live tests | `security_block_query_live.rs`, `security_block_count_live.rs` |
| P-43 no duplicate implementation | proved — `identity_where!` and `columns!` are single-source; two close statements replace the incorrect shared one; cleanup probe consolidated to one test | `sql.rs`, test files |
| P-44 one concept, one definition | proved — `Step(#[source] SecurityBlockError)` keeps one domain error type and exact panel text; `StepMessage` handles only scenario shape errors | `replay/mod.rs` |
| P-45 complexity budget | proved — maxima 219 code lines and 38-line function; no suppression or placeholder; raw SQL literals reformatted for readability | measurement command in PLAN final section |
| P-48 record | proved — BOARD S9e1 canonical path with `verify` status, refreshed counts, control SHA and corrections recorded; no history rewritten | `coordination/BOARD.md`, `PLAN.md` final section |

### S-9e1 last guard/docs follow-up (2026-11-29)

| Perspective | Status | Evidence |
|---|---|---|
| P-08 ordering | proved — expiry closes at the boundary and holds `ended_by = Some(9)` on a raw legacy row | `expiry_preserves_ended_by_on_a_raw_active_row` |
| P-11 idempotency | proved — guard failure is one test in the live target; DB drop guard still owns cleanup | `security_block_live.rs`, `support/security_block.rs` |
| P-14 unicode | n/a — no localized text; scenario unchanged at 37/366 and hash `7ac9d152…` | parity report |
| P-20 login parity | proved — strict TS timestamp helper matches Rust parser; scenario unchanged; parity twice 37/37 | `login_ledger_time.ts`, `tests/login_ledger_time.test.ts` |
| P-21 SQL injection | proved — all mutations remain static bound SQL; only `EXPIRE` was mutated by the control and restored byte-identically | `sql.rs`, control SHA |
| P-28 secrets | proved — loopback + one DB segment + no query/fragment on all four guards, including bracketed IPv6; direct calls fail before connecting | guard matrix in PLAN final section |
| P-33 RLS | n/a — scratch database only; no production role, policy or schema touched | PLAN final section |
| P-35 dependencies | proved — no manifest/lock change; pinned vitest 4.1.12 / tsc 5.9.3; temporary symlink removed | panel gate logs |
| P-42 cache semantics | n/a — no queue; boundary and count tests still pass in the 488-test cms-db run | `security_block_query_live.rs` |
| P-43 no duplicate implementation | proved — one guard rule set expressed per language, no copied ledger logic; new time helper is the single TS parser | `login_ledger_time.ts` |
| P-44 one concept, one definition | proved — `scenarioDate` owns timestamp parsing; `EXPIRE` is the single expiry statement | helper and `sql.rs` |
| P-45 complexity budget | proved — maxima 219 code lines / 38-line function; no suppressions or placeholders | measurement command in PLAN final section |
| P-48 record | proved — BOARD S9e1 canonical path stays `verify`; counts, control SHA and guard matrix refreshed | `coordination/BOARD.md`, `PLAN.md` final section |

## Retired

(none)
