# Performance baseline matrix

Measured at `feat/rust-trunk-reconcile` @ `0f5fd4dd` (register landed at `2b4dd29d`) on
2026-11-28, host `Linux 7.3.4-1-cachyos`, same machine and same tree for every row.

## Ground rules

- A baseline is a command, a workload and a measured value on this host. A number imported from
  another project is not a baseline.
- Three warm runs, median reported; cold outliers are named, not hidden. One run is labelled
  `single-run`.
- `gap` is a named blocker with an owner and the command that will close it. `gap` never becomes
  `measured` by relabelling.
- Every candidate must be run on the **same workload, data, hardware class and toolchain**. A
  faster candidate on a smaller workload is not a result.
- `cargo test --workspace` without `CMS_DB_TEST_URL` is **red by design defect, not by tree defect**:
  `commit_invalidation_live` panics (`CMS_DB_TEST_URL must name a scratch database`) instead of
  skipping, and three repeated plain runs were 93 passed / 2 failed. The parent gate exports the
  scratch URL and runs `--test-threads=1`, where the same tree is 1,435 / 0 / 2.
- Rust debug binaries are not a release-size baseline. They are recorded because they are the only
  binaries this checkout has built; release rows stay `gap` until the release build completes.

## Matrix

| ID | Surface | Owner | Category | Unit | Workload | Command | Baseline | Confidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| P-01 | Repository gates | — | process wall time | seconds | all 9 gates, coverage and performance included | `bash scripts/__gates.sh` | **1.336** median of 3 warm runs (1.336, 1.363, 1.307) | fact | measured |
| P-02 | Rust workspace tests | — | test wall time + count | seconds / tests | scratch `CMS_DB_TEST_URL` + `CMS_REDIS_TEST_URL`, serial to avoid cross-test races | `CMS_DB_TEST_URL=<scratch> CMS_REDIS_TEST_URL=<scratch> cargo test --workspace --quiet -- --test-threads=1` (cwd `backend/`) | **59.901 s**, **1,488 passed / 0 failed / 2 ignored**, merged tree with S9e0 | fact | measured |
| P-03 | Panel typecheck | — | wall time | seconds | whole panel, `--noEmit` | `bunx tsc --noEmit` (cwd `admin-panel/`) | **7.718** median of 3 warm runs (102.643 cold, 7.718, 7.216) | fact | measured |
| P-04 | Panel test suite | — | wall time + count | seconds / files / tests | full vitest run, twice | `bunx vitest run` (cwd `admin-panel/`) | **87.340 s** and **88.873 s**, median **88.106 s**; both **390 files / 5,141 tests passed** | fact | measured |
| P-05 | Rust binary footprint | — | binary size | bytes | 7 release bins in `backend/target/release/` | `find backend/target/release -maxdepth 1 -type f -perm -111 -printf '%f %s\n'` | cms-checker 990,784; cms-evaluation 8,996,400; cms-log-service 922,152; cms-proxy 6,619,736; cms-resource-service 1,544,880; cms-scoring 7,716,904; cms-worker 7,370,632 | fact | measured (release) |
| P-06 | Python standalone proxy guard | — | test wall time | seconds | one non-pytest suite | `python3 tests/test_proxy_score_guard.py` | **0.276 s**, `OK` | fact | measured (not a full Python baseline) |
| P-07 | Python runtime | first-slice harness | latency / throughput / memory | seconds / req/s / MiB | contest and admin request paths | needs `python3 -m venv`, editable install, Postgres, `cms.toml` | `python3 -c 'import cms'` fails: `ModuleNotFoundError: No module named 'cms'`; `pytest` is not installed | fact | gap |
| P-08 | Rust service RPC | first-slice harness | latency / throughput / error rate | ms / calls-s / % | one request per service RPC | needs a load client against a composed stack | no harness exists | unknown | gap |
| P-09 | Database read/write | first-slice harness | latency / rows-s | ms / rows-s | representative reads and writes on scratch Postgres 15 | `cms-pg15-p` at `127.0.0.1:15437`, empty schema | no harness exists | unknown | gap |
| P-10 | Contest and admin HTTP | first-slice harness | latency / throughput / error rate | ms / req-s / % | route-level request mix | needs a live Rust contest/admin server and fixtures | no harness exists | unknown | gap |
| P-11 | Build and packaging | build owner | cold build time / image size | seconds / MiB | release workspace; Docker image | `cargo build --release --workspace`; docker build | **129.321 s** release workspace, 7 bins; image not built | fact | measured / image gap |
| P-12 | Resource ceilings | first-slice harness | RSS / CPU / concurrency | MiB / cores / clients | steady-state service under load | needs cgroup and load harness | no harness exists | unknown | gap |
| P-13 | `cms-log-service` startup | — | startup latency | ms | release binary to the "listening on" line, 3 runs | `LOG_SERVICE_ADDR=127.0.0.1:0 RPC_SECRET=<scratch> LOG_DIR=<scratch> backend/target/release/cms-log-service` | **3 ms** median of 3 (3, 4, 3); Python comparator unavailable (P-07) | fact | measured (Rust only) |
| P-14 | `cms-checker` startup | — | startup latency | ms | release binary to the "listening on" line, 3 runs | `CHECKER_SERVICE_PORT=0 CHECKER_SERVICE_SHARD=0 RPC_SECRET=<scratch> CMS_SERVICES=<peer-table> backend/target/release/cms-checker` | **2 ms** median of 3 (13 cold, 2, 1); Python comparator unavailable (P-07) | fact | measured (Rust only) |
| P-15 | `cms-resource-service` startup | — | startup latency | ms | release binary to the "listening on" line, 3 runs | `RESOURCE_SERVICE_ADDR=127.0.0.1:0 RPC_SECRET=<scratch> RESOURCE_SERVICE_COORD=ResourceService,0 CMS_SERVICES=<service-table> backend/target/release/cms-resource-service` | **1 ms** median of 3 (8 cold, 1, 1); Python comparator unavailable (P-07) | fact | measured (Rust only) |
| P-16 | `cms-scoring` startup | — | startup latency | ms | release binary to the "listening on" line, 3 runs, scratch DB | `DATABASE_URL=<scratch> SCORING_SERVICE_PORT=0 SCORING_SERVICE_SHARD=0 RPC_SECRET=<scratch> backend/target/release/cms-scoring` | **8 ms** median of 3 (15 cold, 8, 8); Python comparator unavailable (P-07) | fact | measured (Rust only) |

## Run stability

The merged parent gate was run three times on 2026-11-29. Run 1 failed
`cms-grading --test sandbox_archive` after 719 passes (3 passed / 1 failed in that target); runs 2 and
3 were **1,488 passed / 0 failed / 2 ignored**. `sandbox_archive` alone then passed **4/0 three times**
with `--test-threads=1`. This is an open flake, not a proven permanent failure: do not call the
full-suite result deterministic until the cross-test or environment trigger is found.

## What the first slice must add

The first Rust slice closes at least one `gap` row with the same-workload rule. A slice that only
adds unit tests closes no performance row, and must say so in its landing record instead of claiming
a performance result.

| Slice | Row it closes | Required evidence |
|---|---|---|
| first slice: Python log-service retirement | **P-13** startup baseline, added as Rust-only | release binary time-to-listening, 3 runs; Python comparator unavailable (P-07), so no before/after speed claim |

## Gate

`scripts/__check_performance_baseline.sh` checks that the matrix still has every row, that no row is
`TBD`, and that every `gap` row names an owner. It is a **completeness gate**, not a performance
proof: the measured values remain evidence only when the command above was actually run.

Run it directly:

```bash
bash scripts/__check_performance_baseline.sh
```

Negative control: copy this file, change `P-01` status to `TBD`, run the checker, and require a
non-zero exit before restoring the file byte-identically.
