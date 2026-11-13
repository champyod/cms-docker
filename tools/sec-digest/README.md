# sec-digest (Rust)

The CMS daily security digest: collect vendor advisories, merge them, rank them
against what this fleet actually runs, render the template brief, and — when the
model chain answers — let a model write the prose under a hard id guard. It then
**delivers** the brief to the webhook; `--no-deliver` renders without calling it.
The Python tool at `~/.hermes/scripts/sec-daily` is retired (`53eff78f`); the
cron job builds this crate from `.worktrees/digest-cron` and runs the binary.

```bash
cargo build --release
cargo test
./target/release/sec-digest                           # collect, rank, render, deliver
./target/release/sec-digest --no-deliver --print-brief # render and print, never call the webhook
./target/release/sec-digest --no-llm --print-brief     # deterministic template only
./target/release/sec-digest --dry-run                  # collect, print nothing, deliver nothing
```

`--print-brief` prints the brief on stdout and a status line on stderr whose
`model=` field names the slot that wrote it (`template` when none did).
`SEC_DIGEST_CHAIN` overrides the chain file (default
`~/.hermes/scripts/sec-daily/chain.json`) and `AUTOCLAW_CMD` replaces the
GUI-only `autoclaw` slot with a CLI command. A slot that cannot start, times out,
exits non-zero or names an id outside the input is reported on stderr with its
reason, and the next slot is tried.
`--dry-run` wins over `--print-brief`: it collects, reports feed status on
stderr, and prints no brief. `--window-hours` defaults to 26. `--hub` (or
`CMS_HUB_ROOT`) points the inventory at a checkout other than
`/mnt/Datas/Champ/Coding/Repos/CMS-Hub`.

Delivery reads `DIGEST_WEBHOOK_URL` first and `DISCORD_WEBHOOK_URL` second, and
**refuses** when neither is set rather than rendering and staying silent — the
failure the Python job kept hiding. The message is cut on a line boundary at 1900
characters (Discord's own limit is 2000) and says that it was cut.

## Dependencies, and why each one is here

| Crate | Why |
|---|---|
| `serde` + `serde_json` | The feeds are JSON and the run record is JSON. Field names match the Python payload so the same reader can consume either. |
| `ureq` | Blocking HTTP. The digest is a cron one-shot; an async runtime would be a scheduler inside a scheduler. |
| `regex` | Every parser (RSS items, compose image lines, `FROM` lines, pip pins, CPE-ish tokens) is a verbatim port of a Python regex. Keeping the patterns identical is the cheapest way to keep behaviour identical. The `regex` crate has no lookaround, so the two boundary rules live in `matchtext.rs`. |
| `chrono` | Feeds emit RFC3339, RFC2822 and bare dates; the 26h window and the 30h scan-staleness rule need real UTC arithmetic. |
| `clap` | The CLI contract (`--no-llm`, `--print-brief`, `--dry-run`, `--no-deliver`, `--window-hours`, `--hub`). |

No async runtime, no HTTP-client zoo, no TOML parser (`Cargo.lock` package blocks
are read directly for name/version, four fields, rather than pulling a crate).

## Layout

```
src/
  model.rs        Advisory (one shape for every feed) + Feeds buckets
  timeutil.rs     parse_dt across the shapes feeds use, the 26h window
  http.rs         blocking fetch, disk cache, retries, errors as sentences
  matchtext.rs    word-boundary matching the regex crate cannot express
  inventory/      keys.rs (product vocabulary), scan.rs (compose/Dockerfiles),
                  manifests.rs (package.json, Cargo.lock, pip, learn docs)
  feeds/          kev.rs, usn.rs (JSON + RSS fallback), news.rs, rss.rs
  rank/           merge.rs (cross-feed dedupe), mod.rs (classification, stats)
  render.rs       template brief, fleet block, chat-fit trimming
  llm/            chain.json slots, EXTRA_BIN resolution, prompt, output guard,
                  one subprocess per slot with a hard timeout
  fleet_state/    probe script + parser, scan line, exec (argv, hard timeouts),
                  repos.rs (git/gh per checkout), servers.rs (one ssh per host),
                  waivers.rs, collect.rs (assembly), lines.rs (rendering)
  record.rs       the run record (what the LLM stage will consume)
tests/            parity suites + fixtures (JSON/XML) + Python-generated golden brief
```

Failure rules, ported verbatim from the Python tool:

- a feed that fails is reported as failed, in `could not read: …` and on stderr —
  a quiet day and a broken feed never look alike;
- an advisory is only "ours" if a product key in its products is in the inventory;
- a CVE not in the input can never appear in the brief: the model's answer is
  rejected (`invented ids: …`), the next slot is tried, and the template takes
  over when none is left — asserted with real subprocesses in `tests/llm_chain.rs`;
- a probe that did not answer is `UNREACHABLE`, a scan that stopped is `SCAN STALE`,
  a scan that never reported is `scan: NOT REPORTED`;
- an empty inventory matches nothing, it does not match everything.

## Parity

`tests/` ports the deterministic assertions of `test_digest.py` (version ranges,
cross-feed merging, ranking, seen-state freshness, brief rendering, chat-fit
trimming) and all of `test_fleet_state.py` (probe contract, unreachable host,
fresh/stale/missing scan lines). `tests/fixtures/golden_brief.md` was captured
from the *Python* renderer before it was retired; the Rust renderer reproduces it
byte for byte, which is what keeps the port honest now that the oracle is gone.

`tests/fixtures/fleet_parity.json` is generated by
`tests/fixtures/regen_fleet_parity.py`, which runs the **Python** collector with a
scripted `_run` and a frozen clock and records the lines it printed. The Rust test
feeds the same scripted commands to `collect()` and must produce the same bytes —
CI titles (§40), PR titles (§60) and subjects (§70) are cut in the fixture, so the
truncation rules are covered rather than merely present.

Two deliberate deviations, both to make the output stable rather than to change it:

- news ids come from FNV-1a of the title, not Python's salted `hash()`, so dedupe
  works across runs;
- `as_lines_at(state, now)` takes a clock instead of reading the wall clock, so the
  30h scan rule is testable.

One deliberate fix on a failure path: an ssh that exits non-zero without the
`__error__` marker (a refused key, a dead route) returns stderr and no `kernel=`
line. The Python collector renders that as `kernel ? … no pending security updates`,
which reads as healthy; this build turns it into `UNREACHABLE — <last stderr line>`
because the probe script always prints `kernel=` first.

## Not ported yet (next steps)

- NVD and GitHub advisory feeds, and the Arch AVG feed (which needs the CVE set
  from the first two). `vers::in_range` is implemented and tested for GHSA ranges.
- Writing `seen.json`: the build only *reads* the existing seen-state, so `· new`
  is accurate but nothing this crate sends advances it.
