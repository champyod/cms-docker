# System/backend coverage register

Authoritative row-level register for the CMS-Hub Rust-only migration. Base measurement at
`feat/rust-trunk-reconcile` @ `2b4dd29d` on 2026-11-28, reconciled after the Python log-service
retirement in this commit. The current tree is the scope authority; upstream provenance never
excludes a row.

**594 backend rows: 390 Python files + 202 TypeScript backend files.**
- Python: 72,067 newline-counted lines; 369 port-target, 23 retire-with-approval.
- TypeScript backend: 25,992 lines; 202 port-target.
- Retained frontend and data authority are separate rows below and are not counted as backend migration.
- One Python row is a symlink fixture (`cmstestsuite/code/incorrect-fileio-with-stdio.py`); the other 389 are regular files.

## 1. Classification rules

| Disposition | Meaning | Evidence rule |
|---|---|---|
| port-target | capability must exist in Rust before this row can close | current source + runtime/feature mapping |
| retire-with-approval | source may be deleted only after the recorded approval and a proven replacement/no live caller | recorded decision at the cited line |
| retained-frontend | UI/template/static surface preserved; no backend ownership | separate retained table |

`status` is the current runtime state, not a completion claim: every unmigrated backend row is `legacy-only`.
A row moves to `proven-equivalent` only when the real runtime path, parity evidence and negative control exist.

## 2. Aggregate coverage

| Area | Files | Lines | Retire-approved rows |
|---|---:|---:|---:|
| Test harness | 141 | 22,260 | 0 |
| Server actions | 66 | 11,032 | 0 |
| Backend libs (Prisma/server-only) | 77 | 9,687 | 0 |
| Grading engine | 43 | 8,452 | 0 |
| Data layer | 21 | 6,862 | 0 |
| Contest web server | 24 | 5,657 | 0 |
| CLI tools | 27 | 5,568 | 0 |
| Admin web server | 23 | 5,452 | 23 |
| API handlers | 57 | 4,499 | 0 |
| DB updaters | 49 | 3,247 | 0 |
| RPC services | 7 | 2,023 | 0 |
| Transport and RPC | 9 | 2,613 | 0 |
| Server shared | 13 | 2,311 | 0 |
| Contest/task loaders | 5 | 2,246 | 0 |
| Shared primitives | 14 | 1,976 | 0 |
| Core config, i18n, plugin | 7 | 1,583 | 0 |
| Task environment | 3 | 1,093 | 0 |
| Panel CLI | 2 | 774 | 0 |
| Packaging and install | 2 | 405 | 0 |
| Docs builder | 2 | 323 | 0 |
| **Backend total** | **594** | **98,063** | **23** |

## 3. Current runtime ratchet

Measured at `0f5fd4dd`; this replaces the plan's stale 4-service figure.

| Touchpoint | Current count | Evidence |
|---|---:|---|
| Services whose command is a Python entrypoint | **2** (`cmsAdminWebServer`, `cmsContestWebServer`) | `docker-compose.yml` command blocks |
| Healthchecks that shell out to `python3 -c` | **3** (log, resource, evaluation) | `grep -c 'python3 -c' docker-compose.yml` |
| Dockerfile lines naming Python | **6** (4 packages + 2 install steps) | `grep -nE 'python3|install.py' Dockerfile` |
| Shell scripts invoking Python | **15** | `grep -rlE 'python3|python ' scripts/*.sh \| wc -l` |
| CI lines naming Python | **14** | `grep -rniE 'python' .github/workflows/*.yml \| wc -l` |
| Installed Python entrypoints | **33** (6 service scripts + 27 console scripts) | `src/setup.py` |

## 4. Retired with approval

| Path | Lines | Replacement | Evidence |
|---|---:|---|---|
| `src/cms/service/LogService.py` | 122 | `cms-svc` log service, binary `cms-log-service` | `docker-compose.yml:177` runs `cms-log-service`; Rust tests `cms-svc/tests/log/service.rs`, `formatter.rs`, `log_service/startup.rs`; only Python importer was the deleted unit test |
| `src/scripts/cmsLogService` | 48 | `cms-log-service` binary | no compose command, script, or test names it after the retirement |
| `scripts/__cmsLogService` | 48 | `cms-log-service` binary | development launcher; its only import target was the removed Python module |
| `src/cms/service/Checker.py` | 92 | `cms-svc` checker, binary `cms-checker` | `docker-compose.yml:317` runs `cms-checker`; Rust tests `checker_bin/{startup,serving}.rs` and `checker/{main,scripted}.rs`; only importers were the two deleted launchers |
| `src/scripts/cmsChecker` | 49 | `cms-checker` binary | installed entrypoint removed from `src/setup.py` |
| `src/cms/service/ResourceService.py` | 481 | `cms-svc` resource service, binary `cms-resource-service` | `docker-compose.yml:223` runs `cms-resource-service`; Rust `resource_service_bin/{startup,serving}.rs` (9 tests) plus `resource_service/*`; only importers were the two deleted launchers and its unit test |
| `src/scripts/cmsResourceService` | 79 | `cms-resource-service` binary | installed entrypoint removed from `src/setup.py` |
| `scripts/__cmsResourceService` | 79 | `cms-resource-service` binary | development launcher with no remaining caller |
| `src/cmstestsuite/unit_tests/service/ResourceServiceTest.py` | 98 | Rust `resource_service` tests | its only import target was the removed Python module |
| `src/docker/_cms-stresstest-internal.sh` | 35 | `cms-resource-service` | started the removed Python service; no remaining caller |
| `src/cms/service/ScoringService.py` | 235 | `cms-scoring`, binary `cms-scoring` | `docker-compose.yml:270` runs `cms-scoring`; Rust `cms-scoring/tests/{binary,api_live,service_live,run_live}.rs`; only importers were the two deleted launchers and its unit test |
| `src/scripts/cmsScoringService` | 51 | `cms-scoring` binary | installed entrypoint removed from `src/setup.py` |
| `scripts/__cmsScoringService` | 51 | `cms-scoring` binary | development launcher with no remaining caller |
| `src/cmstestsuite/unit_tests/service/ScoringServiceTest.py` | 146 | Rust scoring tests | its only import target was the removed Python module |
| `scripts/__cmsChecker` | 49 | `cms-checker` binary | development launcher with no remaining caller |
| `src/cmstestsuite/unit_tests/service/LogServiceTest.py` | 80 | Rust service tests above | its only import target was the removed Python module |

`src/cms/service/LogService.py` was a `port-target` row that became `retire-with-approval` only after the
Rust service was already the deployed command. The retirement is recorded in `PLAN.md` as S-6f1.

## 4. Stale-count reconciliation

| Record | Stale value | Current measurement | Action |
|---|---:|---:|---|
| `PLAN.md:39-41` six-area total | 405 files / 76,707 lines | 390 files / 72,067 lines including support rows | corrected note in PLAN |
| `PLAN.md:40,128,131` every `.py` | 409 files / 77,443 lines | 390 files / 72,067 lines | corrected note in PLAN |
| `epics/017:17` measured start | 393 files / 74,425 lines | historical start only, not current | annotated as historical |
| `PLAN.md:55-70` Python runtime | 4 services, 4 healthchecks, 2 image steps, 15 scripts, 13 CI lines | 2 services, 3 healthchecks, 6 image lines, 15 scripts, 14 CI lines | corrected note in PLAN |
| `src/cmsranking` | 13 files / 2,441 lines in old table | absent — S-4 landed | corrected note in PLAN |

## 5. Retained frontend and data authority

| Surface | Files | Lines | Why retained |
|---|---:|---:|---|
| Next.js components + pages + client/shared lib | 837 | 77,235 | frontend UI/UX; calls Rust API after migration |
| TypeScript frontend tests | 398 | 60,749 | frontend/verification; add Rust backend tests separately |
| Contest/admin templates and static assets | 119 | n/a | visual frontend preserved; served by Rust, not Python/Jinja |
| Prisma schema + SQL | 83 | 8,790 | database authority; no schema change in this epic |

## 6. Python file appendix (390 rows)

| ID | Path | Lines | Area | Disposition | Status | Rust target | Basis |
|---|---|---:|---|---|---|---|---|
| PY-0001 | `src/cms/__init__.py` | 81 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0002 | `src/cms/conf.py` | 257 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0003 | `src/cms/db/__init__.py` | 181 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0004 | `src/cms/db/actor.py` | 183 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0005 | `src/cms/db/admin.py` | 70 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0006 | `src/cms/db/base.py` | 330 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0007 | `src/cms/db/contest.py` | 499 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0008 | `src/cms/db/drop.py` | 84 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0009 | `src/cms/db/filecacher.py` | 954 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0010 | `src/cms/db/fsobject.py` | 447 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0011 | `src/cms/db/init.py` | 52 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0012 | `src/cms/db/permissions.py` | 145 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0013 | `src/cms/db/security_block.py` | 56 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0014 | `src/cms/db/session.py` | 184 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0015 | `src/cms/db/submission.py` | 799 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0016 | `src/cms/db/task.py` | 646 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0017 | `src/cms/db/types.py` | 248 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0018 | `src/cms/db/user.py` | 439 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0019 | `src/cms/db/username/__init__.py` | 41 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0020 | `src/cms/db/username/models.py` | 175 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0021 | `src/cms/db/username/resolution.py` | 211 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0022 | `src/cms/db/usertest.py` | 550 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0023 | `src/cms/db/util.py` | 568 | Data layer | port-target | legacy-only | cms-db | runtime |
| PY-0024 | `src/cms/grading/Job.py` | 793 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0025 | `src/cms/grading/ParameterTypes.py` | 237 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0026 | `src/cms/grading/Sandbox.py` | 1539 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0027 | `src/cms/grading/__init__.py` | 87 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0028 | `src/cms/grading/language.py` | 180 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0029 | `src/cms/grading/languagemanager.py` | 111 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0030 | `src/cms/grading/languages/__init__.py` | 17 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0031 | `src/cms/grading/languages/c11_gcc.py` | 64 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0032 | `src/cms/grading/languages/cpp11_gpp.py` | 63 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0033 | `src/cms/grading/languages/cpp14_gpp.py` | 64 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0034 | `src/cms/grading/languages/cpp17_gpp.py` | 64 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0035 | `src/cms/grading/languages/cpp20_gpp.py` | 63 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0036 | `src/cms/grading/languages/csharp_mono.py` | 69 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0037 | `src/cms/grading/languages/haskell_ghc.py` | 70 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0038 | `src/cms/grading/languages/java_jdk.py` | 93 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0039 | `src/cms/grading/languages/pascal_fpc.py` | 62 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0040 | `src/cms/grading/languages/php.py` | 62 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0041 | `src/cms/grading/languages/python3_cpython.py` | 81 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0042 | `src/cms/grading/languages/python3_pypy.py` | 81 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0043 | `src/cms/grading/languages/rust.py` | 50 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0044 | `src/cms/grading/scoretypes/GroupMin.py` | 48 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0045 | `src/cms/grading/scoretypes/GroupMul.py` | 50 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0046 | `src/cms/grading/scoretypes/GroupThreshold.py` | 55 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0047 | `src/cms/grading/scoretypes/Sum.py` | 162 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0048 | `src/cms/grading/scoretypes/__init__.py` | 66 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0049 | `src/cms/grading/scoretypes/abc.py` | 525 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0050 | `src/cms/grading/scoring.py` | 291 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0051 | `src/cms/grading/steps/__init__.py` | 47 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0052 | `src/cms/grading/steps/compilation.py` | 155 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0053 | `src/cms/grading/steps/evaluation.py` | 299 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0054 | `src/cms/grading/steps/messages.py` | 83 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0055 | `src/cms/grading/steps/stats.py` | 157 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0056 | `src/cms/grading/steps/trusted.py` | 282 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0057 | `src/cms/grading/steps/utils.py` | 111 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0058 | `src/cms/grading/steps/whitediff.py` | 173 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0059 | `src/cms/grading/tasktypes/Batch.py` | 397 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0060 | `src/cms/grading/tasktypes/BatchAndOutput.py` | 158 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0061 | `src/cms/grading/tasktypes/Communication.py` | 444 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0062 | `src/cms/grading/tasktypes/OutputOnly.py` | 138 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0063 | `src/cms/grading/tasktypes/TwoSteps.py` | 352 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0064 | `src/cms/grading/tasktypes/__init__.py` | 73 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0065 | `src/cms/grading/tasktypes/abc.py` | 242 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0066 | `src/cms/grading/tasktypes/util.py` | 294 | Grading engine | port-target | legacy-only | cms-grading / cms-sandbox / cms-worker | runtime |
| PY-0067 | `src/cms/io/PsycoGevent.py` | 104 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0068 | `src/cms/io/__init__.py` | 50 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0069 | `src/cms/io/priorityqueue.py` | 416 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0070 | `src/cms/io/proxy_trust.py` | 45 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0071 | `src/cms/io/rpc.py` | 931 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0072 | `src/cms/io/service.py` | 391 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0073 | `src/cms/io/triggeredservice.py` | 392 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0074 | `src/cms/io/web_rpc.py` | 152 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0075 | `src/cms/io/web_service.py` | 132 | Transport and RPC | port-target | legacy-only | cms-proto / cms-svc | runtime |
| PY-0076 | `src/cms/locale/__init__.py` | 26 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0077 | `src/cms/locale/locale.py` | 402 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0078 | `src/cms/log.py` | 408 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0079 | `src/cms/plugin.py` | 65 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0080 | `src/cms/server/__init__.py` | 26 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0081 | `src/cms/server/admin/__init__.py` | 22 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0082 | `src/cms/server/admin/authentication.py` | 185 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0083 | `src/cms/server/admin/formatting.py` | 44 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0084 | `src/cms/server/admin/handlers/__init__.py` | 234 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0085 | `src/cms/server/admin/handlers/admin.py` | 172 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0086 | `src/cms/server/admin/handlers/admin_security.py` | 211 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0087 | `src/cms/server/admin/handlers/base.py` | 909 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0088 | `src/cms/server/admin/handlers/contest.py` | 237 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0089 | `src/cms/server/admin/handlers/contestannouncement.py` | 83 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0090 | `src/cms/server/admin/handlers/contestquestion.py` | 198 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0091 | `src/cms/server/admin/handlers/contestranking.py` | 151 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0092 | `src/cms/server/admin/handlers/contestsubmission.py` | 64 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0093 | `src/cms/server/admin/handlers/contesttask.py` | 208 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0094 | `src/cms/server/admin/handlers/contestuser.py` | 293 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0095 | `src/cms/server/admin/handlers/dataset.py` | 632 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0096 | `src/cms/server/admin/handlers/main.py` | 233 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0097 | `src/cms/server/admin/handlers/submission.py` | 218 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0098 | `src/cms/server/admin/handlers/task.py` | 530 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0099 | `src/cms/server/admin/handlers/user.py` | 402 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0100 | `src/cms/server/admin/handlers/usertest.py` | 67 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0101 | `src/cms/server/admin/jinja2_toolbox.py` | 68 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0102 | `src/cms/server/admin/rpc_authorization.py` | 85 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0103 | `src/cms/server/admin/server.py` | 206 | Admin web server | retire-with-approval | legacy-only | cms-api write API (Q4 A) | admin-decision |
| PY-0104 | `src/cms/server/captcha.py` | 388 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0105 | `src/cms/server/captcha_health.py` | 80 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0106 | `src/cms/server/captcha_provider.py` | 131 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0107 | `src/cms/server/contest/__init__.py` | 22 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0108 | `src/cms/server/contest/authentication.py` | 443 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0109 | `src/cms/server/contest/communication.py` | 195 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0110 | `src/cms/server/contest/formatting.py` | 149 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0111 | `src/cms/server/contest/handlers/__init__.py` | 120 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0112 | `src/cms/server/contest/handlers/api.py` | 281 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0113 | `src/cms/server/contest/handlers/base.py` | 214 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0114 | `src/cms/server/contest/handlers/communication.py` | 87 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0115 | `src/cms/server/contest/handlers/contest.py` | 417 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0116 | `src/cms/server/contest/handlers/main.py` | 501 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0117 | `src/cms/server/contest/handlers/task.py` | 116 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0118 | `src/cms/server/contest/handlers/tasksubmission.py` | 422 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0119 | `src/cms/server/contest/handlers/taskusertest.py` | 321 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0120 | `src/cms/server/contest/handlers/username.py` | 96 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0121 | `src/cms/server/contest/jinja2_toolbox.py` | 60 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0122 | `src/cms/server/contest/phase_management.py` | 244 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0123 | `src/cms/server/contest/server.py` | 175 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0124 | `src/cms/server/contest/submission/__init__.py` | 55 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0125 | `src/cms/server/contest/submission/check.py` | 231 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0126 | `src/cms/server/contest/submission/file_matching.py` | 295 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0127 | `src/cms/server/contest/submission/file_retrieval.py` | 153 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0128 | `src/cms/server/contest/submission/utils.py` | 157 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0129 | `src/cms/server/contest/submission/workflow.py` | 521 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0130 | `src/cms/server/contest/tokening.py` | 382 | Contest web server | port-target | legacy-only | cms-contest-web-server | runtime |
| PY-0131 | `src/cms/server/credits.py` | 142 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0132 | `src/cms/server/file_middleware.py` | 122 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0133 | `src/cms/server/jinja2_toolbox.py` | 311 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0134 | `src/cms/server/login_counter_backend.py` | 282 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0135 | `src/cms/server/login_counters.py` | 349 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0136 | `src/cms/server/login_exemption.py` | 61 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0137 | `src/cms/server/login_lockout_ledger.py` | 85 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0138 | `src/cms/server/login_refusal.py` | 114 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0139 | `src/cms/server/util.py` | 220 | Server shared | port-target | legacy-only | cms-contest-web-server / cms-api | runtime |
| PY-0142 | `src/cms/service/ProxyService.py` | 780 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0145 | `src/cms/service/Worker.py` | 197 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0146 | `src/cms/service/__init__.py` | 21 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0147 | `src/cms/service/esoperations.py` | 603 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0148 | `src/cms/service/flushingdict.py` | 109 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0149 | `src/cms/service/ranking_projection.py` | 205 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0150 | `src/cms/service/scoringoperations.py` | 108 | RPC services | port-target | legacy-only | service crates | runtime |
| PY-0151 | `src/cms/util.py` | 344 | Core config, i18n, plugin | port-target | legacy-only | core/config crate | runtime |
| PY-0152 | `src/cmscommon/__init__.py` | 19 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0153 | `src/cmscommon/archive.py` | 308 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0154 | `src/cmscommon/binary.py` | 41 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0155 | `src/cmscommon/commands.py` | 41 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0156 | `src/cmscommon/conf_parser.py` | 183 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0157 | `src/cmscommon/constants.py` | 26 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0158 | `src/cmscommon/cookies.py` | 54 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0159 | `src/cmscommon/crypto.py` | 333 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0160 | `src/cmscommon/datetime.py` | 110 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0161 | `src/cmscommon/digest.py` | 75 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0162 | `src/cmscommon/eventsource.py` | 400 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0163 | `src/cmscommon/importers.py` | 138 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0164 | `src/cmscommon/mimetypes.py` | 111 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0165 | `src/cmscommon/terminal.py` | 137 | Shared primitives | port-target | legacy-only | cms-proto / cms-db / core | runtime |
| PY-0166 | `src/cmscontrib/AddAdmin.py` | 91 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0167 | `src/cmscontrib/AddParticipation.py` | 184 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0168 | `src/cmscontrib/AddStatement.py` | 111 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0169 | `src/cmscontrib/AddSubmission.py` | 236 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0170 | `src/cmscontrib/AddTeam.py` | 73 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0171 | `src/cmscontrib/AddTestcases.py` | 125 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0172 | `src/cmscontrib/AddUser.py` | 153 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0173 | `src/cmscontrib/CleanFiles.py` | 88 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0174 | `src/cmscontrib/DumpExporter.py` | 472 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0175 | `src/cmscontrib/DumpImporter.py` | 539 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0176 | `src/cmscontrib/DumpUpdater.py` | 152 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0177 | `src/cmscontrib/ExportSubmissions.py` | 266 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0178 | `src/cmscontrib/ImportContest.py` | 446 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0179 | `src/cmscontrib/ImportDataset.py` | 143 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0180 | `src/cmscontrib/ImportTask.py` | 242 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0181 | `src/cmscontrib/ImportTeam.py` | 163 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0182 | `src/cmscontrib/ImportUser.py` | 185 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0183 | `src/cmscontrib/PrometheusExporter.py` | 350 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0184 | `src/cmscontrib/RemoveContest.py` | 73 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0185 | `src/cmscontrib/RemoveParticipation.py` | 83 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0186 | `src/cmscontrib/RemoveSubmissions.py` | 137 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0187 | `src/cmscontrib/RemoveTask.py` | 90 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0188 | `src/cmscontrib/RemoveUser.py` | 64 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0189 | `src/cmscontrib/SpoolExporter.py` | 267 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0190 | `src/cmscontrib/TelegramBot.py` | 479 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0191 | `src/cmscontrib/__init__.py` | 37 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0192 | `src/cmscontrib/importing.py` | 319 | CLI tools | port-target | legacy-only | tools/cms-tui + cms-cli | operator-tool |
| PY-0193 | `src/cmscontrib/loaders/__init__.py` | 93 | Contest/task loaders | port-target | legacy-only | shared import CLI crate | operator-tool |
| PY-0194 | `src/cmscontrib/loaders/base_loader.py` | 337 | Contest/task loaders | port-target | legacy-only | shared import CLI crate | operator-tool |
| PY-0195 | `src/cmscontrib/loaders/italy_yaml.py` | 953 | Contest/task loaders | port-target | legacy-only | shared import CLI crate | operator-tool |
| PY-0196 | `src/cmscontrib/loaders/polygon.py` | 459 | Contest/task loaders | port-target | legacy-only | shared import CLI crate | operator-tool |
| PY-0197 | `src/cmscontrib/loaders/tps.py` | 404 | Contest/task loaders | port-target | legacy-only | shared import CLI crate | operator-tool |
| PY-0198 | `src/cmscontrib/updaters/__init__.py` | 16 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0199 | `src/cmscontrib/updaters/update_1.py` | 200 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0200 | `src/cmscontrib/updaters/update_10.py` | 47 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0201 | `src/cmscontrib/updaters/update_11.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0202 | `src/cmscontrib/updaters/update_12.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0203 | `src/cmscontrib/updaters/update_13.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0204 | `src/cmscontrib/updaters/update_14.py` | 36 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0205 | `src/cmscontrib/updaters/update_15.py` | 91 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0206 | `src/cmscontrib/updaters/update_16.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0207 | `src/cmscontrib/updaters/update_17.py` | 41 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0208 | `src/cmscontrib/updaters/update_18.py` | 41 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0209 | `src/cmscontrib/updaters/update_19.py` | 43 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0210 | `src/cmscontrib/updaters/update_2.py` | 143 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0211 | `src/cmscontrib/updaters/update_20.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0212 | `src/cmscontrib/updaters/update_21.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0213 | `src/cmscontrib/updaters/update_22.py` | 50 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0214 | `src/cmscontrib/updaters/update_23.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0215 | `src/cmscontrib/updaters/update_24.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0216 | `src/cmscontrib/updaters/update_25.py` | 72 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0217 | `src/cmscontrib/updaters/update_26.py` | 170 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0218 | `src/cmscontrib/updaters/update_27.py` | 45 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0219 | `src/cmscontrib/updaters/update_28.py` | 54 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0220 | `src/cmscontrib/updaters/update_29.py` | 90 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0221 | `src/cmscontrib/updaters/update_3.py` | 47 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0222 | `src/cmscontrib/updaters/update_30.py` | 51 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0223 | `src/cmscontrib/updaters/update_31.py` | 57 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0224 | `src/cmscontrib/updaters/update_32.py` | 71 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0225 | `src/cmscontrib/updaters/update_33.py` | 209 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0226 | `src/cmscontrib/updaters/update_34.py` | 36 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0227 | `src/cmscontrib/updaters/update_35.py` | 35 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0228 | `src/cmscontrib/updaters/update_36.py` | 118 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0229 | `src/cmscontrib/updaters/update_37.py` | 43 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0230 | `src/cmscontrib/updaters/update_38.py` | 46 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0231 | `src/cmscontrib/updaters/update_39.py` | 44 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0232 | `src/cmscontrib/updaters/update_4.py` | 53 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0233 | `src/cmscontrib/updaters/update_40.py` | 43 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0234 | `src/cmscontrib/updaters/update_41.py` | 165 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0235 | `src/cmscontrib/updaters/update_42.py` | 41 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0236 | `src/cmscontrib/updaters/update_43.py` | 66 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0237 | `src/cmscontrib/updaters/update_44.py` | 61 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0238 | `src/cmscontrib/updaters/update_45.py` | 48 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0239 | `src/cmscontrib/updaters/update_46.py` | 58 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0240 | `src/cmscontrib/updaters/update_47.py` | 44 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0241 | `src/cmscontrib/updaters/update_5.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0242 | `src/cmscontrib/updaters/update_50.py` | 76 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0243 | `src/cmscontrib/updaters/update_6.py` | 162 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0244 | `src/cmscontrib/updaters/update_7.py` | 42 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0245 | `src/cmscontrib/updaters/update_8.py` | 57 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0246 | `src/cmscontrib/updaters/update_9.py` | 57 | DB updaters | port-target | legacy-only | cms-db maintenance binary | operator-tool |
| PY-0247 | `src/cmstaskenv/Test.py` | 306 | Task environment | port-target | legacy-only | cms-grading / cms-worker | runtime |
| PY-0248 | `src/cmstaskenv/__init__.py` | 16 | Task environment | port-target | legacy-only | cms-grading / cms-worker | runtime |
| PY-0249 | `src/cmstaskenv/cmsMake.py` | 771 | Task environment | port-target | legacy-only | cms-grading / cms-worker | runtime |
| PY-0250 | `src/cmstestsuite/RunFunctionalTests.py` | 270 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0251 | `src/cmstestsuite/RunTimeTest.py` | 133 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0252 | `src/cmstestsuite/StressTest.py` | 484 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0253 | `src/cmstestsuite/Test.py` | 265 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0254 | `src/cmstestsuite/Tests.py` | 494 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0255 | `src/cmstestsuite/__init__.py` | 69 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0256 | `src/cmstestsuite/code/communication-many-correct-user1.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0257 | `src/cmstestsuite/code/communication-many-correct-user2.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0258 | `src/cmstestsuite/code/communication-many-incorrect-user1.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0259 | `src/cmstestsuite/code/communication-many-incorrect-user2.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0260 | `src/cmstestsuite/code/communication-stdio-correct.py` | 13 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0261 | `src/cmstestsuite/code/communication-stdio-incorrect.py` | 13 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0262 | `src/cmstestsuite/code/communication-stubbed-correct.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0263 | `src/cmstestsuite/code/communication-stubbed-incorrect.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0264 | `src/cmstestsuite/code/compile-fail.py` | 1 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0265 | `src/cmstestsuite/code/correct-fileio.py` | 4 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0266 | `src/cmstestsuite/code/correct-stdio.py` | 4 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0267 | `src/cmstestsuite/code/half-correct-fileio.py` | 6 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0268 | `src/cmstestsuite/code/half-correct-stdio.py` | 7 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0269 | `src/cmstestsuite/code/incorrect-fileio-with-stdio.py` | 4 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0270 | `src/cmstestsuite/code/incorrect-fileio.py` | 4 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0271 | `src/cmstestsuite/code/incorrect-stdio.py` | 4 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0272 | `src/cmstestsuite/code/managed-correct.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0273 | `src/cmstestsuite/code/managed-incorrect.py` | 2 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0274 | `src/cmstestsuite/code/nonzero-return-fileio.py` | 7 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0275 | `src/cmstestsuite/code/nonzero-return-stdio.py` | 5 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0276 | `src/cmstestsuite/code/oom-heap.py` | 5 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0277 | `src/cmstestsuite/code/timeout-cputime.py` | 6 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0278 | `src/cmstestsuite/coverage.py` | 68 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0279 | `src/cmstestsuite/functionaltestframework.py` | 392 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0280 | `src/cmstestsuite/i18n/parse_msgfmt.py` | 39 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0281 | `src/cmstestsuite/profiling.py` | 71 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0282 | `src/cmstestsuite/programstarter.py` | 324 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0283 | `src/cmstestsuite/tasks/__init__.py` | 16 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0284 | `src/cmstestsuite/tasks/batch_50/__init__.py` | 87 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0285 | `src/cmstestsuite/tasks/batch_and_output/__init__.py` | 47 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0286 | `src/cmstestsuite/tasks/batch_fileio/__init__.py` | 40 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0287 | `src/cmstestsuite/tasks/batch_fileio_managed/__init__.py` | 52 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0288 | `src/cmstestsuite/tasks/batch_fileio_managed/code/grader.py` | 6 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0289 | `src/cmstestsuite/tasks/batch_stdio/__init__.py` | 40 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0290 | `src/cmstestsuite/tasks/communication_fifoio_stubbed/__init__.py` | 48 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0291 | `src/cmstestsuite/tasks/communication_fifoio_stubbed/code/stub.py` | 18 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0292 | `src/cmstestsuite/tasks/communication_many_fifoio_stubbed/__init__.py` | 49 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0293 | `src/cmstestsuite/tasks/communication_many_fifoio_stubbed/code/stub.py` | 23 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0294 | `src/cmstestsuite/tasks/communication_many_stdio_stubbed/__init__.py` | 49 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0295 | `src/cmstestsuite/tasks/communication_many_stdio_stubbed/code/stub.py` | 20 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0296 | `src/cmstestsuite/tasks/communication_stdio/__init__.py` | 43 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0297 | `src/cmstestsuite/tasks/communication_stdio_stubbed/__init__.py` | 48 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0298 | `src/cmstestsuite/tasks/communication_stdio_stubbed/code/stub.py` | 16 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0299 | `src/cmstestsuite/tasks/outputonly/__init__.py` | 38 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0300 | `src/cmstestsuite/tasks/outputonly_comparator/__init__.py` | 40 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0301 | `src/cmstestsuite/tasks/twosteps/__init__.py` | 43 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0302 | `src/cmstestsuite/tasks/twosteps_comparator/__init__.py` | 44 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0303 | `src/cmstestsuite/testrunner.py` | 352 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0304 | `src/cmstestsuite/unit_tests/__init__.py` | 18 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0305 | `src/cmstestsuite/unit_tests/admin_credits_render.py` | 70 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0306 | `src/cmstestsuite/unit_tests/admin_credits_test.py` | 262 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0307 | `src/cmstestsuite/unit_tests/cmscommon/binary_test.py` | 89 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0308 | `src/cmstestsuite/unit_tests/cmscommon/commands_test.py` | 50 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0309 | `src/cmstestsuite/unit_tests/cmscommon/crypto_test.py` | 278 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0310 | `src/cmstestsuite/unit_tests/cmscommon/datetime_test.py` | 64 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0311 | `src/cmstestsuite/unit_tests/cmscommon/digest_test.py` | 90 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0312 | `src/cmstestsuite/unit_tests/cmscommon/mimetypes_test.py` | 64 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0313 | `src/cmstestsuite/unit_tests/cmscontrib/AddAdminTest.py` | 65 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0314 | `src/cmstestsuite/unit_tests/cmscontrib/AddParticipationTest.py` | 122 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0315 | `src/cmstestsuite/unit_tests/cmscontrib/AddStatementTest.py` | 112 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0316 | `src/cmstestsuite/unit_tests/cmscontrib/AddSubmissionTest.py` | 298 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0317 | `src/cmstestsuite/unit_tests/cmscontrib/DumpExporterTest.py` | 292 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0318 | `src/cmstestsuite/unit_tests/cmscontrib/DumpImporterTest.py` | 406 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0319 | `src/cmstestsuite/unit_tests/cmscontrib/ImportContestTest.py` | 362 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0320 | `src/cmstestsuite/unit_tests/cmscontrib/ImportDatasetTest.py` | 130 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0321 | `src/cmstestsuite/unit_tests/cmscontrib/ImportTaskTest.py` | 283 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0322 | `src/cmstestsuite/unit_tests/cmscontrib/ImportTeamTest.py` | 102 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0323 | `src/cmstestsuite/unit_tests/cmscontrib/ImportUserTest.py` | 125 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0324 | `src/cmstestsuite/unit_tests/cmscontrib/PasswordWritersTest.py` | 401 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0325 | `src/cmstestsuite/unit_tests/conftest.py` | 7 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0326 | `src/cmstestsuite/unit_tests/contest_credits_test.py` | 81 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0327 | `src/cmstestsuite/unit_tests/cookies_test.py` | 53 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0328 | `src/cmstestsuite/unit_tests/credits_loader_test.py` | 193 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0329 | `src/cmstestsuite/unit_tests/credits_schema.py` | 215 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0330 | `src/cmstestsuite/unit_tests/credits_test.py` | 182 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0331 | `src/cmstestsuite/unit_tests/databasemixin.py` | 545 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0332 | `src/cmstestsuite/unit_tests/db/filecacher_test.py` | 387 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0333 | `src/cmstestsuite/unit_tests/db/session_test.py` | 102 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0334 | `src/cmstestsuite/unit_tests/db/user_test.py` | 70 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0335 | `src/cmstestsuite/unit_tests/filesystemmixin.py` | 70 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0336 | `src/cmstestsuite/unit_tests/grading/ParameterTypesTest.py` | 203 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0337 | `src/cmstestsuite/unit_tests/grading/SandboxTest.py` | 66 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0338 | `src/cmstestsuite/unit_tests/grading/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0339 | `src/cmstestsuite/unit_tests/grading/init_test.py` | 71 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0340 | `src/cmstestsuite/unit_tests/grading/scoretypes/GroupMinTest.py` | 189 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0341 | `src/cmstestsuite/unit_tests/grading/scoretypes/GroupMulTest.py` | 189 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0342 | `src/cmstestsuite/unit_tests/grading/scoretypes/GroupThresholdTest.py` | 206 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0343 | `src/cmstestsuite/unit_tests/grading/scoretypes/SumTest.py` | 107 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0344 | `src/cmstestsuite/unit_tests/grading/scoretypes/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0345 | `src/cmstestsuite/unit_tests/grading/scoretypes/scoretypetestutils.py` | 62 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0346 | `src/cmstestsuite/unit_tests/grading/scoring_test.py` | 386 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0347 | `src/cmstestsuite/unit_tests/grading/steps/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0348 | `src/cmstestsuite/unit_tests/grading/steps/compilation_test.py` | 171 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0349 | `src/cmstestsuite/unit_tests/grading/steps/fakeisolatesandbox.py` | 151 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0350 | `src/cmstestsuite/unit_tests/grading/steps/stats_test.py` | 262 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0351 | `src/cmstestsuite/unit_tests/grading/steps/trusted_test.py` | 369 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0352 | `src/cmstestsuite/unit_tests/grading/steps/utils_test.py` | 178 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0353 | `src/cmstestsuite/unit_tests/grading/steps/whitediff_test.py` | 77 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0354 | `src/cmstestsuite/unit_tests/grading/tasktypes/BatchTest.py` | 524 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0355 | `src/cmstestsuite/unit_tests/grading/tasktypes/CommunicationTest.py` | 790 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0356 | `src/cmstestsuite/unit_tests/grading/tasktypes/OutputOnlyTest.py` | 121 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0357 | `src/cmstestsuite/unit_tests/grading/tasktypes/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0358 | `src/cmstestsuite/unit_tests/grading/tasktypes/tasktypetestutils.py` | 175 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0359 | `src/cmstestsuite/unit_tests/grading/tasktypes/util_test.py` | 95 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0360 | `src/cmstestsuite/unit_tests/io/priorityqueue_test.py` | 180 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0361 | `src/cmstestsuite/unit_tests/io/rpc_test.py` | 471 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0362 | `src/cmstestsuite/unit_tests/io/triggeredservice_test.py` | 206 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0363 | `src/cmstestsuite/unit_tests/locale/locale_test.py` | 711 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0364 | `src/cmstestsuite/unit_tests/schema_diff_test.py` | 172 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0365 | `src/cmstestsuite/unit_tests/server/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0366 | `src/cmstestsuite/unit_tests/server/contest/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0367 | `src/cmstestsuite/unit_tests/server/contest/authentication_test.py` | 719 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0368 | `src/cmstestsuite/unit_tests/server/contest/communication_test.py` | 215 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0369 | `src/cmstestsuite/unit_tests/server/contest/phase_management_test.py` | 362 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0370 | `src/cmstestsuite/unit_tests/server/contest/registration_teams_test.py` | 100 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0371 | `src/cmstestsuite/unit_tests/server/contest/submission/__init__.py` | 17 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0372 | `src/cmstestsuite/unit_tests/server/contest/submission/check_test.py` | 483 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0373 | `src/cmstestsuite/unit_tests/server/contest/submission/file_matching_test.py` | 511 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0374 | `src/cmstestsuite/unit_tests/server/contest/submission/file_retrieval_test.py` | 274 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0375 | `src/cmstestsuite/unit_tests/server/contest/submission/utils_test.py` | 248 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0376 | `src/cmstestsuite/unit_tests/server/contest/submission/workflow_test.py` | 771 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0377 | `src/cmstestsuite/unit_tests/server/contest/tokening_test.py` | 299 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0378 | `src/cmstestsuite/unit_tests/server/file_middleware_test.py` | 164 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0379 | `src/cmstestsuite/unit_tests/server/util_test.py` | 95 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0381 | `src/cmstestsuite/unit_tests/service/ProxyServiceTest.py` | 113 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0384 | `src/cmstestsuite/unit_tests/service/WorkerTest.py` | 312 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0385 | `src/cmstestsuite/unit_tests/service/esoperations_test.py` | 424 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0386 | `src/cmstestsuite/unit_tests/service/flushingdict_test.py` | 107 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0387 | `src/cmstestsuite/unit_tests/service/ranking_projection_test.py` | 276 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0388 | `src/cmstestsuite/unit_tests/service/scoringoperations_test.py` | 151 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0389 | `src/cmstestsuite/unit_tests/testidgenerator.py` | 41 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0390 | `src/cmstestsuite/unit_tests/util_test.py` | 197 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0391 | `src/cmstestsuite/web/AWSRequests.py` | 143 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0392 | `src/cmstestsuite/web/CWSRequests.py` | 318 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0393 | `src/cmstestsuite/web/__init__.py` | 271 | Test harness | port-target | legacy-only | Rust test targets + parity harness | test-harness |
| PY-0394 | `src/docs/conf.py` | 249 | Docs builder | port-target | legacy-only | Rust docs tooling | build-tool |
| PY-0395 | `src/docs/gh_links.py` | 74 | Docs builder | port-target | legacy-only | Rust docs tooling | build-tool |
| PY-0396 | `src/install.py` | 219 | Packaging and install | port-target | legacy-only | Cargo workspace + Dockerfile | build-tool |
| PY-0397 | `src/setup.py` | 186 | Packaging and install | port-target | legacy-only | Cargo workspace + Dockerfile | build-tool |

## 7. TypeScript backend appendix (202 rows)

| ID | Path | Lines | Area | Disposition | Status | Rust target | Basis |
|---|---|---:|---|---|---|---|---|
| TS-0001 | `admin-panel/src/app/actions/admin-update-helpers.ts` | 45 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0002 | `admin-panel/src/app/actions/adminPermissions.ts` | 263 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0003 | `admin-panel/src/app/actions/admins.ts` | 257 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0004 | `admin-panel/src/app/actions/announcements.ts` | 119 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0005 | `admin-panel/src/app/actions/appearance.ts` | 82 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0006 | `admin-panel/src/app/actions/audit-export.ts` | 100 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0007 | `admin-panel/src/app/actions/audit.ts` | 307 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0008 | `admin-panel/src/app/actions/auth.ts` | 224 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0009 | `admin-panel/src/app/actions/backupActions.ts` | 74 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0010 | `admin-panel/src/app/actions/backups.ts` | 147 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0011 | `admin-panel/src/app/actions/configTomlActions.ts` | 226 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0012 | `admin-panel/src/app/actions/containerConfig.ts` | 217 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0013 | `admin-panel/src/app/actions/contest-accounts.ts` | 48 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0014 | `admin-panel/src/app/actions/contest-tasks.ts` | 57 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0015 | `admin-panel/src/app/actions/contestTeams.ts` | 84 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0016 | `admin-panel/src/app/actions/contests.ts` | 91 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0017 | `admin-panel/src/app/actions/datasets.ts` | 285 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0018 | `admin-panel/src/app/actions/deployActions.ts` | 97 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0019 | `admin-panel/src/app/actions/docker-ops.ts` | 73 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0020 | `admin-panel/src/app/actions/docker.ts` | 197 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0021 | `admin-panel/src/app/actions/evaluation-lanes-board.ts` | 138 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0022 | `admin-panel/src/app/actions/evaluation-lanes-format.ts` | 112 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0023 | `admin-panel/src/app/actions/evaluationLanes.ts` | 181 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0024 | `admin-panel/src/app/actions/exposureApply.ts` | 120 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0025 | `admin-panel/src/app/actions/groups.ts` | 258 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0026 | `admin-panel/src/app/actions/limitTargets.ts` | 21 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0027 | `admin-panel/src/app/actions/monitor.ts` | 189 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0028 | `admin-panel/src/app/actions/notifications.ts` | 223 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0029 | `admin-panel/src/app/actions/participation-reads.ts` | 42 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0030 | `admin-panel/src/app/actions/participation-settings.ts` | 85 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0031 | `admin-panel/src/app/actions/participation-sql.ts` | 205 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0032 | `admin-panel/src/app/actions/participations.ts` | 258 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0033 | `admin-panel/src/app/actions/questions.ts` | 127 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0034 | `admin-panel/src/app/actions/ranking.ts` | 438 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0035 | `admin-panel/src/app/actions/rankingAppearance.ts` | 395 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0036 | `admin-panel/src/app/actions/rankingConfig.ts` | 110 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0037 | `admin-panel/src/app/actions/rankingOverrides.ts` | 175 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0038 | `admin-panel/src/app/actions/related-reads.ts` | 77 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0039 | `admin-panel/src/app/actions/restore-apply-lock.ts` | 115 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0040 | `admin-panel/src/app/actions/restore-apply-measure-privileges.ts` | 79 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0041 | `admin-panel/src/app/actions/restore-apply-measure.ts` | 371 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0042 | `admin-panel/src/app/actions/restore-apply-resolve.ts` | 155 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0043 | `admin-panel/src/app/actions/restore-apply-steps.ts` | 252 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0044 | `admin-panel/src/app/actions/restore-apply.ts` | 250 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0045 | `admin-panel/src/app/actions/restore-preview-run.ts` | 168 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0046 | `admin-panel/src/app/actions/restore.ts` | 225 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0047 | `admin-panel/src/app/actions/schedules.ts` | 325 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0048 | `admin-panel/src/app/actions/search.ts` | 54 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0049 | `admin-panel/src/app/actions/securityBlocks.ts` | 236 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0050 | `admin-panel/src/app/actions/securityExemptions.ts` | 74 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0051 | `admin-panel/src/app/actions/securityPatching.ts` | 106 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0052 | `admin-panel/src/app/actions/securityTls.ts` | 122 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0053 | `admin-panel/src/app/actions/securityWaf.ts` | 224 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0054 | `admin-panel/src/app/actions/serviceWiring.ts` | 199 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0055 | `admin-panel/src/app/actions/services.ts` | 200 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0056 | `admin-panel/src/app/actions/statements.ts` | 153 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0057 | `admin-panel/src/app/actions/stats.ts` | 11 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0058 | `admin-panel/src/app/actions/submissions.ts` | 827 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0059 | `admin-panel/src/app/actions/tasks.ts` | 55 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0060 | `admin-panel/src/app/actions/team-members.ts` | 73 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0061 | `admin-panel/src/app/actions/teams.ts` | 111 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0062 | `admin-panel/src/app/actions/testcase-support.ts` | 34 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0063 | `admin-panel/src/app/actions/testcases.ts` | 159 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0064 | `admin-panel/src/app/actions/users.ts` | 134 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0065 | `admin-panel/src/app/actions/workerConfig.ts` | 139 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0066 | `admin-panel/src/app/actions/workers.ts` | 34 | Server actions | port-target | legacy-only | Rust write API / service | Server actions |
| TS-0067 | `admin-panel/src/app/api/attachments/[id]/route.ts` | 29 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0068 | `admin-panel/src/app/api/attachments/route.ts` | 48 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0069 | `admin-panel/src/app/api/audit/stream/route.ts` | 30 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0070 | `admin-panel/src/app/api/backups/[name]/route.ts` | 36 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0071 | `admin-panel/src/app/api/backups/export/route.ts` | 39 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0072 | `admin-panel/src/app/api/backups/upload/route.ts` | 114 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0073 | `admin-panel/src/app/api/containers/stream/route.ts` | 48 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0074 | `admin-panel/src/app/api/contest-usernames/route.ts` | 142 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0075 | `admin-panel/src/app/api/contestant-groups/[id]/members/route.ts` | 106 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0076 | `admin-panel/src/app/api/contestant-groups/[id]/route.ts` | 107 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0077 | `admin-panel/src/app/api/contestant-groups/route.ts` | 60 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0078 | `admin-panel/src/app/api/contests/[id]/route.ts` | 72 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0079 | `admin-panel/src/app/api/contests/batch/route.ts` | 83 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0080 | `admin-panel/src/app/api/contests/route.ts` | 26 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0081 | `admin-panel/src/app/api/datasets/[id]/clone/route.ts` | 31 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0082 | `admin-panel/src/app/api/datasets/[id]/managers/route.ts` | 63 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0083 | `admin-panel/src/app/api/datasets/[id]/route.ts` | 166 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0084 | `admin-panel/src/app/api/datasets/route.ts` | 77 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0085 | `admin-panel/src/app/api/deploy/status/[operationId]/route.ts` | 170 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0086 | `admin-panel/src/app/api/evaluation/lanes/stream/route.ts` | 43 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0087 | `admin-panel/src/app/api/managers/[id]/route.ts` | 27 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0088 | `admin-panel/src/app/api/notifications/stream/route.ts` | 32 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0089 | `admin-panel/src/app/api/questions/stream/route.ts` | 24 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0090 | `admin-panel/src/app/api/ranking/avatars/[user]/route.ts` | 103 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0091 | `admin-panel/src/app/api/ranking/logo/route.ts` | 176 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0092 | `admin-panel/src/app/api/ranking/stream/route.ts` | 38 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0093 | `admin-panel/src/app/api/resources/stream/route.ts` | 98 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0094 | `admin-panel/src/app/api/security/findings/route.ts` | 171 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0095 | `admin-panel/src/app/api/statements/[id]/route.ts` | 29 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0096 | `admin-panel/src/app/api/statements/route.ts` | 46 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0097 | `admin-panel/src/app/api/submissions/[id]/files/zip/route.ts` | 134 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0098 | `admin-panel/src/app/api/submissions/[id]/route.ts` | 85 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0099 | `admin-panel/src/app/api/submissions/[id]/stream/route.ts` | 62 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0100 | `admin-panel/src/app/api/submissions/[id]/testcase/[testcaseId]/route.ts` | 29 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0101 | `admin-panel/src/app/api/submissions/stream/route.ts` | 44 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0102 | `admin-panel/src/app/api/tasks/[id]/diagnostics/route.ts` | 15 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0103 | `admin-panel/src/app/api/tasks/[id]/route.ts` | 33 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0104 | `admin-panel/src/app/api/tasks/batch/route.ts` | 70 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0105 | `admin-panel/src/app/api/tasks/route.ts` | 18 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0106 | `admin-panel/src/app/api/teams/[id]/route.ts` | 70 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0107 | `admin-panel/src/app/api/teams/route.ts` | 41 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0108 | `admin-panel/src/app/api/teams/stream/route.ts` | 22 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0109 | `admin-panel/src/app/api/testcases/[id]/route.ts` | 66 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0110 | `admin-panel/src/app/api/testcases/route.ts` | 90 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0111 | `admin-panel/src/app/api/username-policies/route.ts` | 109 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0112 | `admin-panel/src/app/api/users/[id]/route.ts` | 108 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0113 | `admin-panel/src/app/api/users/batch/credentialActions.ts` | 250 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0114 | `admin-panel/src/app/api/users/batch/enrollmentActions.ts` | 186 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0115 | `admin-panel/src/app/api/users/batch/participationActions.ts` | 38 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0116 | `admin-panel/src/app/api/users/batch/profileActions.ts` | 101 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0117 | `admin-panel/src/app/api/users/batch/route.ts` | 56 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0118 | `admin-panel/src/app/api/users/bulk/bulkRowPreparation.ts` | 210 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0119 | `admin-panel/src/app/api/users/bulk/route.ts` | 184 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0120 | `admin-panel/src/app/api/users/credentials/[token]/route.ts` | 69 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0121 | `admin-panel/src/app/api/users/route.ts` | 129 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0122 | `admin-panel/src/app/api/users/stream/route.ts` | 22 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0123 | `admin-panel/src/app/api/workers/stream/route.ts` | 24 | API handlers | port-target | legacy-only | Rust write API / service | API handlers |
| TS-0124 | `admin-panel/src/lib/active-contest.ts` | 47 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0125 | `admin-panel/src/lib/admin-access-queries.ts` | 64 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0126 | `admin-panel/src/lib/admin-helpers.ts` | 94 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0127 | `admin-panel/src/lib/admin-names.ts` | 14 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0128 | `admin-panel/src/lib/admin-permission-guards.ts` | 88 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0129 | `admin-panel/src/lib/admin-sorting.ts` | 34 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0130 | `admin-panel/src/lib/audit-sorting.ts` | 30 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0131 | `admin-panel/src/lib/audit.ts` | 237 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0132 | `admin-panel/src/lib/auth.ts` | 161 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0133 | `admin-panel/src/lib/contest-binding.ts` | 151 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0134 | `admin-panel/src/lib/contest-sorting.ts` | 38 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0135 | `admin-panel/src/lib/contests-repo.ts` | 323 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0136 | `admin-panel/src/lib/credential-generation.ts` | 46 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0137 | `admin-panel/src/lib/dataset-cloning.ts` | 58 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0138 | `admin-panel/src/lib/db-actor-request.ts` | 66 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0139 | `admin-panel/src/lib/entity-names.ts` | 198 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0140 | `admin-panel/src/lib/evaluation-endpoint.ts` | 78 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0141 | `admin-panel/src/lib/evaluation-read-model-judging-state.ts` | 22 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0142 | `admin-panel/src/lib/evaluation-read-models.ts` | 296 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0143 | `admin-panel/src/lib/fsobjects.ts` | 37 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0144 | `admin-panel/src/lib/group-sorting.ts` | 28 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0145 | `admin-panel/src/lib/live/cursors.ts` | 17 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0146 | `admin-panel/src/lib/panel-actions/contest-accounts.ts` | 280 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0147 | `admin-panel/src/lib/panel-actions/contest-tasks.ts` | 184 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0148 | `admin-panel/src/lib/panel-actions/patching-bulk-waive-plan.ts` | 243 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0149 | `admin-panel/src/lib/panel-actions/patching-waivers.ts` | 117 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0150 | `admin-panel/src/lib/panel-actions/ranking-config.ts` | 134 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0151 | `admin-panel/src/lib/panel-actions/ranking-overrides.ts` | 235 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0152 | `admin-panel/src/lib/panel-actions/registry.ts` | 297 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0153 | `admin-panel/src/lib/panel-actions/root-actor.ts` | 27 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0154 | `admin-panel/src/lib/participation-insert.ts` | 30 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0155 | `admin-panel/src/lib/people-read-model-types.ts` | 118 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0156 | `admin-panel/src/lib/people-read-models.ts` | 236 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0157 | `admin-panel/src/lib/permissions.ts` | 119 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0158 | `admin-panel/src/lib/prisma-selects.ts` | 89 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0159 | `admin-panel/src/lib/prisma.ts` | 250 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0160 | `admin-panel/src/lib/queries/contest-detail.ts` | 249 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0161 | `admin-panel/src/lib/queries/contest-edit.ts` | 103 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0162 | `admin-panel/src/lib/queries/task-detail.ts` | 205 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0163 | `admin-panel/src/lib/queries/task-statements.ts` | 67 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0164 | `admin-panel/src/lib/questions-reader.ts` | 42 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0165 | `admin-panel/src/lib/ranking-appearance.ts` | 74 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0166 | `admin-panel/src/lib/ranking-config-store.ts` | 61 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0167 | `admin-panel/src/lib/ranking-hides.ts` | 254 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0168 | `admin-panel/src/lib/ranking-impact.ts` | 154 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0169 | `admin-panel/src/lib/ranking-projection.ts` | 272 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0170 | `admin-panel/src/lib/ranking-shards.ts` | 94 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0171 | `admin-panel/src/lib/redirect.ts` | 26 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0172 | `admin-panel/src/lib/security/block-ledger.ts` | 209 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0173 | `admin-panel/src/lib/security/exemption-scopes.ts` | 21 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0174 | `admin-panel/src/lib/security/login-activity.ts` | 129 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0175 | `admin-panel/src/lib/security/login-surfaces.ts` | 26 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0176 | `admin-panel/src/lib/security/patching-feed-push.ts` | 240 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0177 | `admin-panel/src/lib/security/patching-ingest.ts` | 242 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0178 | `admin-panel/src/lib/security/patching-read-flips.ts` | 116 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0179 | `admin-panel/src/lib/security/patching-read-scan.ts` | 142 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0180 | `admin-panel/src/lib/security/patching-read-types.ts` | 39 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0181 | `admin-panel/src/lib/security/patching-read-where.ts` | 90 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0182 | `admin-panel/src/lib/security/patching-read.ts` | 219 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0183 | `admin-panel/src/lib/security/patching.ts` | 404 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0184 | `admin-panel/src/lib/security/scan-notify.ts` | 122 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0185 | `admin-panel/src/lib/security/scan-runs.ts` | 76 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0186 | `admin-panel/src/lib/security/signal-ledger.ts` | 93 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0187 | `admin-panel/src/lib/security/verdict-flip.ts` | 146 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0188 | `admin-panel/src/lib/security/waiver-cover.ts` | 26 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0189 | `admin-panel/src/lib/server/target-permissions.ts` | 42 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0190 | `admin-panel/src/lib/service-wiring-store.ts` | 38 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0191 | `admin-panel/src/lib/services/contests.ts` | 303 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0192 | `admin-panel/src/lib/services/tasks.ts` | 243 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0193 | `admin-panel/src/lib/submission-sorting.ts` | 26 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0194 | `admin-panel/src/lib/task-diagnostics.ts` | 57 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0195 | `admin-panel/src/lib/task-sorting.ts` | 30 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0196 | `admin-panel/src/lib/team-sorting.ts` | 30 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0197 | `admin-panel/src/lib/teams.ts` | 14 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0198 | `admin-panel/src/lib/testcase-upload.ts` | 128 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0199 | `admin-panel/src/lib/user-sorting.ts` | 40 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0200 | `admin-panel/src/lib/worker-stats.ts` | 309 | Backend libs (Prisma/server-only) | port-target | legacy-only | Rust write API / service | Backend libs (Prisma/server-only) |
| TS-0201 | `admin-panel/src/cli/main.ts` | 46 | Panel CLI | port-target | legacy-only | Rust write API / service | Panel CLI |
| TS-0202 | `admin-panel/src/cli/panel.ts` | 728 | Panel CLI | port-target | legacy-only | Rust write API / service | Panel CLI |

## 8. Register audit

Run these before changing the register:

```bash
# row count and aggregate
awk -F'|' '/^\| PY-[0-9]+ \|/ {py++} /^\| TS-[0-9]+ \|/ {ts++} END {print py, ts}' dev/migration/COVERAGE-REGISTER.md
# every current Python file appears once
find src -name '*.py' -printf 'src/%P\n' | sort > /tmp/py-current
awk -F'`' '/^\| PY-[0-9]+ \|/ {print $2}' dev/migration/COVERAGE-REGISTER.md | sort > /tmp/py-register
diff /tmp/py-current /tmp/py-register
```

Expected: `397 202` and an empty diff. The TypeScript set is computed from the same four groups named in
the appendix: all `src/app/actions`, all `src/app/api`, `src/lib` files importing Prisma or marked
`use server`, and all `src/cli`.

Every row is either a port target or an approved retirement. No file is exempt because its name
sounds like frontend or infrastructure. Frontend rows are retained, not deleted.
